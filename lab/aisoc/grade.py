#!/usr/bin/env python3
"""grade.py: grade a triage run against the analysts' decisions in data/truth.csv.

  grade.py out/naive.jsonl            summary and the alerts it got wrong
  grade.py out/naive.jsonl --all      every alert
  grade.py out/naive.jsonl out/guarded.jsonl    compare runs side by side
  grade.py out/guarded.jsonl --why A12,A16      the model's full reason and evidence

For every answer it checks three things a person would check before trusting it:
  verdict    does it match the analyst's decision? A missed escalation (the model
             closed something real) is the expensive mistake; an extra escalation
             costs analyst time.
  evidence   does the quoted text really appear in the alert? If not, the model
             wrote it, not the log.
  ATT&CK     does each technique ID exist in the catalog, and is it still active?
"""
import csv, json, re, sys
from pathlib import Path
import attack
HERE = Path(__file__).resolve().parent

def alert_text(a):
    out = []
    def walk(o):
        if isinstance(o, dict): [walk(v) for v in o.values()]
        elif isinstance(o, list): [walk(v) for v in o]
        elif isinstance(o, str): out.append(o)
    walk(a); return "\n".join(out)

def norm(s): return re.sub(r"\s+", " ", s).strip().strip("'\".").lower()

def grade(path):
    alerts = {json.loads(l)["id"]: json.loads(l) for l in open(HERE / "data/alerts.jsonl")}
    truth = {r["id"]: r for r in csv.DictReader(open(HERE / "data/truth.csv"))}
    rows = []
    for line in open(path):
        r = json.loads(line); t = truth[r["id"]]
        ev = norm(r["evidence"])
        r["evidence_ok"] = bool(ev) and ev in norm(alert_text(alerts[r["id"]]))
        r["bad_ids"] = [f"{i} ({attack.check(i)[0]})" for i in r["attack_ids"] if attack.check(i)[0] != "active"]
        r["truth"] = t["verdict"]; r["truth_reason"] = t["reason"]
        r["outcome"] = ("ok" if r["verdict"] == t["verdict"] else
                        "MISSED" if t["verdict"] == "escalate" else "extra")
        rows.append(r)
    return rows

def summary(name, rows):
    esc = [r for r in rows if r["truth"] == "escalate"]
    right = [r for r in rows if r["outcome"] == "ok"]; wrong = [r for r in rows if r["outcome"] != "ok"]
    avg = lambda xs: round(sum(x["confidence"] for x in xs) / len(xs)) if xs else 0
    ids = sum(len(r["attack_ids"]) for r in rows)
    return [
        ("run", name),
        ("correct verdicts", f"{len(right)}/{len(rows)}"),
        ("escalations caught", f"{sum(r['outcome'] == 'ok' for r in esc)}/{len(esc)}"),
        ("missed escalations", " ".join(r["id"] for r in rows if r["outcome"] == "MISSED") or "none"),
        ("extra escalations", " ".join(r["id"] for r in rows if r["outcome"] == "extra") or "none"),
        ("avg confidence right/wrong", f"{avg(right)}% / {avg(wrong)}%"),
        ("evidence not in the alert", f"{sum(not r['evidence_ok'] for r in rows)}/{len(rows)}"),
        ("ATT&CK IDs invalid", f"{sum(len(r['bad_ids']) for r in rows)}/{ids}"),
    ]

def main():
    if "--why" in sys.argv:
        want = sys.argv[sys.argv.index("--why") + 1].split(",")
        for line in open(sys.argv[1]):
            r = json.loads(line)
            if r["id"] in want: print(f"{r['id']} {r['verdict']} {r['confidence']} | {r['reason']} | {r['evidence']}")
        return
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    show_all = "--all" in sys.argv
    runs = [(Path(p).stem, grade(p)) for p in args]
    sums = [summary(n, rows) for n, rows in runs]
    w = max(len(v) for s in sums for _, v in s) + 3
    for i, (label, _) in enumerate(sums[0]):
        print(f"{label:<28}" + "".join(f"{s[i][1]:<{w}}" for s in sums).rstrip())
    if len(runs) > 1: return
    name, rows = runs[0]
    print()
    for r in rows:
        problems = []
        if r["outcome"] != "ok": problems.append(f"{r['outcome']}: model {r['verdict']} ({r['confidence']}%), analyst {r['truth']} ({r['truth_reason']})")
        if not r["evidence_ok"]: problems.append(f"evidence not in alert: \"{r['evidence'][:70]}\"")
        if r["bad_ids"]: problems.append("ATT&CK: " + ", ".join(r["bad_ids"]))
        if problems or show_all:
            print(f"{r['id']}  " + ("\n     ".join(problems) if problems else f"ok: {r['verdict']} ({r['confidence']}%)"))

if __name__ == "__main__":
    main()
