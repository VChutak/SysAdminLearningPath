"""test_rules.py: unit tests for the Sigma rules in rules/, with no SIEM needed.

For every rule rules/NAME.yml there must be a folder tests/NAME/ with
  match/*.json    events the rule must fire on
  nomatch/*.json  events it must stay quiet on (benign look-alikes, known false positives)
Each rule is converted to SQL with pySigma's SQLite backend, the events go into an
in-memory table, and the query runs against each one. Keys starting with _ are notes.
Allow-list entries carry a comment "expires: YYYY-MM-DD"; an expired one fails too, so
an exception is reviewed instead of living forever.
Exit code 1 if any rule has no tests, any event gives the wrong answer or an exception
has expired, so CI fails.
Needs: pip install sigma-cli pysigma-backend-sqlite pysigma-pipeline-sysmon pysigma-pipeline-windows"""
import json, re, sqlite3, sys
from datetime import date
from pathlib import Path
from sigma.collection import SigmaCollection
from sigma.backends.sqlite import sqliteBackend
from sigma.pipelines.sysmon import sysmon_pipeline
from sigma.pipelines.windows import windows_logsource_pipeline

backend = sqliteBackend(sysmon_pipeline() + windows_logsource_pipeline())
here = Path(__file__).parent
failed = passed = 0

def runs(sql, event):
    db = sqlite3.connect(":memory:")
    cols = [k for k in event if not k.startswith("_")]
    db.execute("CREATE TABLE logs (%s)" % ", ".join(f'"{c}"' for c in cols))
    db.execute("INSERT INTO logs VALUES (%s)" % ",".join("?" * len(cols)), [event[c] for c in cols])
    try:
        return len(db.execute(sql).fetchall()) > 0
    except sqlite3.OperationalError as e:  # the rule uses a field this event lacks: no match
        if "no such column" in str(e):
            return False
        raise

for rule in sorted((here / "rules").glob("*.yml")):
    for line in rule.read_text().splitlines():
        m = re.search(r"expires: (\d{4}-\d{2}-\d{2})", line)
        if m and date.fromisoformat(m.group(1)) < date.today():
            print(f"FAIL {rule.stem}: exception expired on {m.group(1)}: {line.strip()}"); failed += 1
    sql = backend.convert(SigmaCollection.from_yaml(rule.read_text()))[0]
    cases = sorted((here / "tests" / rule.stem).glob("*/*.json"))
    if not cases:
        print(f"FAIL {rule.stem}: no tests"); failed += 1; continue
    for case in cases:
        want = case.parent.name == "match"
        got = runs(sql, json.loads(case.read_text()))
        ok = got == want
        passed += ok; failed += not ok
        if not ok:
            print(f"FAIL {rule.stem}/{case.parent.name}/{case.name}: expected "
                  f"{'a match' if want else 'no match'}, got {'a match' if got else 'none'}")
    print(f"{'ok  ' if all(runs(sql, json.loads(c.read_text())) == (c.parent.name == 'match') for c in cases) else 'FAIL'} {rule.stem} ({len(cases)} events)")
print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
