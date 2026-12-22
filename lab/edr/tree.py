"""tree.py TEXT: find the first process whose command line contains TEXT in web01's
EDR telemetry, then print its ancestry (who started it) and everything it started,
with outgoing connections, the view an EDR console calls the process tree.

    python3 tree.py 'kworker/u8:3'
    python3 tree.py sudo --all        every match, not only the first
    python3 tree.py --file events.jsonl TEXT   read a saved copy instead of web01
"""
import argparse, json, subprocess
from collections import defaultdict

ap = argparse.ArgumentParser()
ap.add_argument("text")
ap.add_argument("--all", action="store_true")
ap.add_argument("--file")
a = ap.parse_args()
raw = open(a.file).read() if a.file else subprocess.run(
    ["docker", "exec", "web01", "cat", "/var/log/edr/events.jsonl"], capture_output=True, text=True, check=True).stdout
events = [json.loads(l) for l in raw.splitlines() if l.strip()]
execs = defaultdict(list)       # pid -> exec events (a pid can exec more than once)
children = defaultdict(list)    # ppid -> child pids, in order seen
conns = defaultdict(list)
for e in events:
    if e["type"] == "exec":
        if e["pid"] not in execs:
            children[e["ppid"]].append(e["pid"])
        execs[e["pid"]].append(e)
    else:
        conns[e["pid"]].append(e)

def label(pid, mark=""):
    if pid not in execs:
        return f"{pid}  (started before the sensor or outside its view)"
    e = execs[pid][-1]
    user = "root" if e["uid"] == 0 else f"uid {e['uid']}"
    line = f"{pid}  {e['ts'][11:23]}  {user:<8} {(e['cmdline'] or e['exe'] + ' (no arguments)')[:110]}{mark}"
    if len(execs[pid]) > 1:   # the process replaced its program (exec) at least once
        line += "\n" + " " * 8 + "was: " + "  ->  ".join(x["exe"] for x in execs[pid][:-1])
    return line

def down(pid, depth, seen):
    kids = [c for c in children.get(pid, []) if c not in seen]
    shown = {}
    for c in kids:                       # repeated identical children (a beacon loop) once, with a count
        cmd = execs[c][-1]["cmdline"] or execs[c][-1]["exe"]
        if cmd in shown and not children.get(c):
            shown[cmd] += 1
            seen.add(c)
            continue
        shown[cmd] = 1
        seen.add(c)
        print("  " * depth + "└─ " + label(c))
        for n in conns.get(c, [])[:1]:
            print("  " * (depth + 1) + f"   ↳ connect {n['dst']}:{n['dport']}  {n['ts'][11:23]}")
        down(c, depth + 1, seen)
    for cmd, n in shown.items():
        if n > 1:
            print("  " * depth + f"   ({n} times in all: {cmd[:70]})")

hits = [p for p, es in execs.items() if any(a.text in e["cmdline"] for e in es)]
if not hits:
    raise SystemExit(f"no process with {a.text!r} in its command line")
for pid in (hits if a.all else hits[:1]):
    chain, p = [], pid
    while p in execs and p not in chain:
        chain.append(p)
        p = execs[p][0]["ppid"]
    chain.append(p)
    print("Ancestry (oldest first):")
    for depth, q in enumerate(reversed(chain)):
        print("  " * depth + ("└─ " if depth else "") + label(q, "   <== match" if q == pid else ""))
    for n in conns.get(pid, []):
        print("  " * len(chain) + f"   ↳ connect {n['dst']}:{n['dport']}  {n['ts'][11:23]}")
    print("Started by it:")
    down(pid, 1, {pid})
    print()
