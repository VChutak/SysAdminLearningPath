#!/usr/bin/env python3
"""purple.py: run harmless technique tests on web01 and see which ones the S07
detection rules catch. Each test in atomics/ is mapped to one ATT&CK technique,
does something small that leaves the same traces as the real technique, and has a
cleanup command.

  purple.py               run every test, wait for the telemetry, grade, clean up
  purple.py P03 P05       run some tests only
  purple.py --list        list the tests

Grading runs detect.py twice: with the S07 rules (../edr/rules) and with the rules
you add in rules/ here. A test counts as DETECTED when an alert fires inside its time
window; the result goes to out/coverage.json for comparing runs.
Needs PyYAML, like detect.py."""
import glob, json, subprocess, sys, time
from pathlib import Path
import yaml
HERE = Path(__file__).resolve().parent
EDR = HERE.parent / "edr"

def sh(user, cmd):
    return subprocess.run(["docker", "exec", "-u", user, "-w", "/root" if user == "root" else f"/home/{user}",
                           "web01", "bash", "-c", cmd], capture_output=True, text=True)

def web01_time():
    # whole seconds: osquery stamps file events to the second, so a window that opened
    # at 11.5 s would miss a file written at 11.6 s and reported as 11.000
    return sh("root", "date -u +%Y-%m-%dT%H:%M:%S").stdout.strip() + ".000"

def alerts(since, rules_dir):
    r = subprocess.run([sys.executable, str(EDR / "detect.py"), "--since", since[11:19], "--json"],
                       cwd=rules_dir, capture_output=True, text=True)
    return [json.loads(l) for l in r.stdout.splitlines() if l.strip()]

def main():
    tests = [yaml.safe_load(open(f)) for f in sorted(glob.glob(str(HERE / "atomics/*.yml")))]
    if "--list" in sys.argv:
        for t in tests: print(f"{t['id']}  {t['attack']:<10} {t['user']:<6} {t['name']}")
        return
    want = [a for a in sys.argv[1:] if not a.startswith("-")]
    if want: tests = [t for t in tests if t["id"] in want]
    windows = []
    for t in tests:
        start = web01_time()
        r = sh(t["user"], t["run"])
        status = "ran" if r.returncode == 0 else f"failed ({r.stderr.strip()[:60]})"
        print(f"{t['id']}  {t['attack']:<10} {status:<8} {t['name']}", flush=True)
        time.sleep(3)
        windows.append((t, start))
    print("waiting 20 s for the sensor and osquery to report ...", flush=True)
    time.sleep(20)
    found = alerts(windows[0][1], EDR) + alerts(windows[0][1], HERE)
    results = []
    for i, (t, start) in enumerate(windows):
        end = windows[i + 1][1] if i + 1 < len(windows) else "9999"
        hits = sorted({f"{a['rule']} {a['title']}" for a in found if start <= a["event"]["ts"][:23] < end})
        results.append({"id": t["id"], "attack": t["attack"], "name": t["name"], "detected": bool(hits), "rules": hits})
    for t, _ in windows:
        if t.get("cleanup"): sh(t["user"], t["cleanup"])
    print()
    for r in results:
        print(f"{r['id']}  {r['attack']:<10} {'DETECTED' if r['detected'] else 'MISSED  '}  " +
              ("; ".join(r["rules"]) if r["rules"] else r["name"]))
    n = sum(r["detected"] for r in results)
    print(f"\ncoverage: {n}/{len(results)} techniques detected; cleanup done")
    (HERE / "out").mkdir(exist_ok=True)
    (HERE / "out/coverage.json").write_text(json.dumps(results, indent=1))

if __name__ == "__main__":
    main()
