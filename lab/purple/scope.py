#!/usr/bin/env python3
"""scope.py: check a planned scan against scope.txt before it runs.

  scope.py TARGET [nmap options...]     exit 0 if allowed, 1 with the reasons if not
Checks: the engagement window, every target address inside an "in" range and not an
"out" host, and no forbidden option. Host names are resolved first: a name can point
anywhere, and scope is about addresses."""
import datetime, ipaddress, socket, sys
from pathlib import Path
conf = {"in": [], "out": [], "forbid_option": []}
for line in (Path(__file__).resolve().parent / "scope.txt").read_text().splitlines():
    line = line.split("#")[0].strip()
    if ":" not in line: continue
    k, v = (s.strip() for s in line.split(":", 1))
    if k in conf and isinstance(conf[k], list): conf[k].append(v)
    else: conf[k] = v
target, opts = sys.argv[1], sys.argv[2:]
problems = []
start, end = (datetime.datetime.fromisoformat(x).replace(tzinfo=datetime.timezone.utc) for x in conf["window"].split())
now = datetime.datetime.now(datetime.timezone.utc)
if not start <= now <= end: problems.append(f"outside the engagement window {conf['window']} (UTC)")
try:
    net = ipaddress.ip_network(target, strict=False)
except ValueError:
    try: net = ipaddress.ip_network(socket.gethostbyname(target))
    except OSError: net = None; problems.append(f"cannot resolve {target}")
if net is not None:
    ins = [ipaddress.ip_network(n) for n in conf["in"]]
    if not any(net.subnet_of(i) for i in ins):
        problems.append(f"{net} is not inside the scope {', '.join(conf['in'])}")
    excluded = set(opts[opts.index("--exclude") + 1].split(",")) if "--exclude" in opts[:-1] else set()
    for o in conf["out"]:
        if ipaddress.ip_address(o) in net and o not in excluded:
            problems.append(f"{o} is excluded from scope but inside {net}: list targets, or add --exclude {o}")
for o in conf["forbid_option"]:
    if any(x == o or x.startswith(o + "=") for x in opts): problems.append(f"option {o} is not allowed in this engagement")
for p in problems: print(f"scope: REFUSED: {p}")
if not problems: print(f"scope: ok ({conf['engagement']}, {net})")
sys.exit(1 if problems else 0)
