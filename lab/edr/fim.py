"""fim.py: what osquery's file monitoring (file_events) saw on web01, one line per file
with every action in order, leaving out the temporary and lock files that tools such
as useradd create and delete in the same second.

    python3 fim.py               all files
    python3 fim.py --since 23:38 only from that time (UTC) on
"""
import argparse, json, re, subprocess
from collections import OrderedDict
from datetime import datetime, timezone

ap = argparse.ArgumentParser()
ap.add_argument("--since", default="00:00")
a = ap.parse_args()
raw = subprocess.run(["docker", "exec", "web01", "cat", "/var/log/osquery/osqueryd.results.log"],
                     capture_output=True, text=True, check=True).stdout
noise = re.compile(r"(\.lock$|\.\d+$|[+-]$|/nshadow$|/tmp\.\w{6}$|/etilqs_)")
files = OrderedDict()
for line in raw.splitlines():
    d = json.loads(line)
    if d.get("name") != "file_events" or d.get("action") != "added":
        continue
    c = d["columns"]
    t = datetime.fromtimestamp(int(c["time"]), timezone.utc).strftime("%H:%M:%S")
    if t < a.since or noise.search(c["target_path"]):
        continue
    f = files.setdefault(c["target_path"], {"first": t, "actions": [], "md5": "", "category": c["category"]})
    if not f["actions"] or f["actions"][-1] != c["action"]:
        f["actions"].append(c["action"])
    f["md5"] = c["md5"] or f["md5"]
for path, f in sorted(files.items(), key=lambda kv: (kv[1]["first"], kv[0])):
    print(f"{f['first']}  {f['category']:<11} {path:<75} {' > '.join(f['actions']):<40} {f['md5'][:12]}")
print(f"{len(files)} files")
