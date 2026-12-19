# beacons.py [conn.log]: score connection pairs in a Zeek JSON conn.log for
# beaconing. Regular gaps (low spread) and identical sizes mean a machine, not a
# person; the same idea as RITA's beacon score, much simplified.
import json, statistics, sys
from collections import defaultdict

pairs = defaultdict(list)
for line in open(sys.argv[1] if len(sys.argv) > 1 else "out/zeek/conn.log"):
    c = json.loads(line)
    if c.get("proto") != "tcp":
        continue
    pairs[(c["id.orig_h"], c["id.resp_h"], c["id.resp_p"])].append((c["ts"], c.get("orig_bytes") or 0))

print(f"{'source':<14}{'destination':<16}{'port':>6}{'conns':>7}{'mean gap':>10}{'spread':>8}{'sizes':>7}{'score':>7}")
rows = []
for (src, dst, port), conns in pairs.items():
    if len(conns) < 6:
        continue  # too few to judge
    conns.sort()
    gaps = [b[0] - a[0] for a, b in zip(conns, conns[1:])]
    mean = statistics.mean(gaps)
    spread = statistics.pstdev(gaps) / mean if mean else 9   # 0 = a perfect clock
    sizes = len({b for _, b in conns})                      # 1 = every request the same size
    score = round(max(0, 1 - spread) * 0.6 + (0.4 if sizes <= 2 else 0), 2)
    rows.append((score, src, dst, port, len(conns), mean, spread, sizes))
for score, src, dst, port, n, mean, spread, sizes in sorted(rows, reverse=True):
    print(f"{src:<14}{dst:<16}{port:>6}{n:>7}{mean:>9.1f}s{spread:>8.2f}{sizes:>7}{score:>7}")
