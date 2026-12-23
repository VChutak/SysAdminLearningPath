#!/usr/bin/env python3
"""timeline.py: one time-ordered story from two sources that survive a wiped host:
the central log host (logs/loghost/files01/) and the filesystem metadata in the UAC
collection (its bodyfile). Each row is tagged [log] or [fs m/c/b] (mtime, ctime,
crtime). A file whose mtime is old but whose ctime is recent was timestomped: the
ctime, which a normal write also updates and which is harder to forge, is the truth.

  timeline.py                         the whole incident window from both sources
  timeline.py --from "HH:MM" --to "HH:MM"   narrow the window (today, UTC)
  timeline.py --grep TEXT             only rows whose text contains TEXT
  timeline.py --logs-only             skip the filesystem, just the log host
"""
import argparse, glob, re, sys, tarfile, io
from datetime import datetime, timezone, date

HERE = __import__("pathlib").Path(__file__).resolve().parent
LOGDIR = HERE / "logs/loghost/files01"

def parse_args():
    p = argparse.ArgumentParser()
    p.add_argument("--from", dest="start"); p.add_argument("--to", dest="end")
    p.add_argument("--grep"); p.add_argument("--logs-only", action="store_true")
    p.add_argument("--collection", default=None)
    return p.parse_args()

def clock(s):
    if s is None: return None
    t = datetime.strptime(s, "%H:%M").time() if len(s) <= 5 else datetime.strptime(s, "%H:%M:%S").time()
    return datetime.combine(date.today(), t, tzinfo=timezone.utc)

def read_logs():
    ev = []
    for f in sorted(glob.glob(str(LOGDIR / "*.log"))):
        prog = f.rsplit("/", 1)[1][:-4]
        for ln in open(f, errors="replace"):
            m = re.match(r"(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?[+-]\d\d:\d\d)\s+\S+\s+(.*)", ln.rstrip("\n"))
            if not m: continue
            t = datetime.fromisoformat(m.group(1)).astimezone(timezone.utc)
            ev.append((t, "log", f"{prog}: {m.group(2)[:120]}"))
    return ev

def read_bodyfile(coll):
    path = coll or sorted(glob.glob(str(HERE / "evidence/collection-*.tar.gz")))[-1]
    with tarfile.open(path) as tf:
        m = next((x for x in tf.getmembers() if x.name.endswith("bodyfile/bodyfile.txt")), None)
        if not m: return []
        data = tf.extractfile(m).read().decode(errors="replace")
    ev = []
    for ln in data.splitlines():
        p = ln.split("|")
        if len(p) < 11: continue
        name = p[1]
        for tag, idx in (("b", 10), ("c", 9), ("m", 8)):
            try: epoch = int(p[idx])
            except ValueError: continue
            if epoch <= 0: continue
            ev.append((datetime.fromtimestamp(epoch, timezone.utc), f"fs {tag}", name))
    return ev

def main():
    a = parse_args()
    ev = read_logs()
    if not a.logs_only:
        ev += read_bodyfile(a.collection)
    if not ev: sys.exit("no events; run ./collect.sh first")
    lo = clock(a.start) or min(t for t, _, _ in ev)
    hi = clock(a.end) or max(t for t, _, _ in ev)
    rows = [(t, s, d) for t, s, d in ev if lo <= t <= hi and (not a.grep or a.grep.lower() in d.lower())]
    for t, s, d in sorted(rows, key=lambda r: (r[0], 0 if r[1] == "log" else 1)):
        print(f"{t:%Y-%m-%d %H:%M:%S}  [{s:<4}] {d}")
    print(f"\n{len(rows)} events from {lo:%H:%M:%S} to {hi:%H:%M:%S}")

main()
