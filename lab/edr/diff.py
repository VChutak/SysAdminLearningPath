"""diff.py OLD.json NEW.json: what appeared, disappeared or changed between two
snapshots from snapshot.sh. Baseline comparison: the quickest way to find
persistence on a machine you have a known-good picture of."""
import json, sys
old, new = (json.load(open(p)) for p in sys.argv[1:3])
key = lambda r: json.dumps(r, sort_keys=True)
total = 0
for table in new:
    rows = {key(r): r for r in old.get(table, []) + new[table]}   # print rows in their own column order
    a = {key(r) for r in old.get(table, [])}
    b = {key(r) for r in new[table]}
    added, removed = sorted(b - a), sorted(a - b)
    if added or removed:
        print(f"== {table}")
        for r in added:
            print("  + " + " | ".join(str(v)[:90] for v in rows[r].values()))
        for r in removed:
            print("  - " + " | ".join(str(v)[:90] for v in rows[r].values()))
        total += len(added) + len(removed)
print(f"{total} differences")
