"""detect.py: run the rules in rules/ over web01's telemetry and print the alerts.

Three log sources, as in a real EDR: exec (program starts) and connect (outgoing
connections) from the eBPF sensor, file (file changes) from osquery's file_events.
The rule format is a small subset of Sigma: fields with the modifiers |contains,
|startswith, |endswith, |re and |not_in, a list of values means "any of these",
and the condition is "selection" or "selection and not filter".

    python3 detect.py                    all alerts
    python3 detect.py --since 23:38:00   only events from that time (UTC) on
    python3 detect.py --json             alerts as JSON lines, for scripts
Needs PyYAML (dnf install python3-pyyaml, apt install python3-yaml).
"""
import argparse, glob, json, re, subprocess
from datetime import datetime, timezone
import yaml

ap = argparse.ArgumentParser()
ap.add_argument("--since", default="")
ap.add_argument("--json", action="store_true")
a = ap.parse_args()
cat = lambda f: subprocess.run(["docker", "exec", "web01", "cat", f], capture_output=True, text=True, check=True).stdout

events = []
for l in cat("/var/log/edr/events.jsonl").splitlines():
    e = json.loads(l)
    e["source"] = e["type"]
    events.append(e)
for l in cat("/var/log/osquery/osqueryd.results.log").splitlines():
    d = json.loads(l)
    if d.get("name") == "file_events" and d.get("action") == "added":
        c = d["columns"]
        ts = datetime.fromtimestamp(int(c["time"]), timezone.utc).isoformat(timespec="milliseconds")
        events.append({"source": "file", "ts": ts, "path": c["target_path"], "action": c["action"], "md5": c["md5"]})
events.sort(key=lambda e: e["ts"])

def match(value, mod, wanted):
    vals = wanted if isinstance(wanted, list) else [wanted]
    if mod == "not_in":
        return value not in vals
    v = "" if value is None else str(value)
    test = {"": lambda w: v == str(w), "contains": lambda w: str(w) in v, "startswith": lambda w: v.startswith(str(w)),
            "endswith": lambda w: v.endswith(str(w)), "re": lambda w: re.search(str(w), v) is not None}[mod]
    return any(test(w) for w in vals)

def block(ev, spec):
    for key, wanted in spec.items():
        field, _, mod = key.partition("|")
        if not match(ev.get(field), mod, wanted):
            return False
    return True

rules = [yaml.safe_load(open(f)) for f in sorted(glob.glob("rules/*.yml"))]
alerts = []
for ev in events:
    if a.since and ev["ts"][11:19] < a.since:
        continue
    for r in rules:
        if r["logsource"] != ev["source"]:
            continue
        d = r["detection"]
        hit = block(ev, d["selection"])
        if hit and d["condition"] == "selection and not filter":
            hit = not block(ev, d["filter"])
        if hit:
            alerts.append((ev, r))

if a.json:
    for ev, r in alerts:
        print(json.dumps({"rule": r["id"], "title": r["title"], "level": r["level"], "attack": r["attack"], "event": ev}))
    raise SystemExit
# Group repeats, as EDR consoles do: one line per rule and file, command line or
# destination, with the time it was first seen and how many events it covers.
groups = {}
for ev, r in alerts:
    what = ev.get("cmdline") or (ev["path"] if ev["source"] == "file" else f"{ev.get('comm')} -> {ev.get('dst')}:{ev.get('dport')}")
    g = groups.setdefault((r["id"], what), {"ev": ev, "r": r, "n": 0})
    g["n"] += 1
for (rid, what), g in groups.items():
    ev, r = g["ev"], g["r"]
    times = f"  (x{g['n']})" if g["n"] > 1 else ""
    print(f"{ev['ts'][11:23]}  {r['level']:<8} {r['id']}  {r['title']}{times}\n{'':14}{','.join(r['attack']):<20} {what[:120]}")
fired = {r["id"] for _, r in alerts}
print(f"\n{len(groups)} alerts ({len(alerts)} matching events) from {len(fired)} of {len(rules)} rules; silent: {', '.join(r['id'] for r in rules if r['id'] not in fired) or 'none'}")
