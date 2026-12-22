"""risk.py: risk-based alerting on top of the rules in rules/.

Instead of one alert per rule hit, every hit becomes a risk event: it adds points to
its host. Points come from the rule's level. A host whose points within 24 hours
reach the threshold, or that shows three or more ATT&CK tactics, becomes ONE alert
with its story attached. The rules keep firing; the analyst queue gets the hosts.
--json prints the alerts as JSON instead (used by lab/soc/playbook.py).
Run detect.sh first to see the rules work. Needs: OpenSearch with logs-windows loaded,
sigma-cli with the opensearch and sysmon plugins."""
import json, re, subprocess, sys, urllib.request
from collections import defaultdict
from datetime import datetime, timedelta
from pathlib import Path

OS = "http://localhost:9200/logs-windows/_search"
POINTS = {"informational": 5, "low": 10, "medium": 25, "high": 50, "critical": 100}
THRESHOLD, WINDOW = 100, timedelta(hours=24)
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))  # localhost, no proxy

def search(query):
    body = json.dumps({"size": 500, "_source": ["@timestamp", "host.name"],
                       "query": {"query_string": {"query": query}}}).encode()
    req = urllib.request.Request(OS, body, {"Content-Type": "application/json"})
    return [h["_source"] for h in json.load(opener.open(req))["hits"]["hits"]]

risk = defaultdict(list)  # host -> [(time, points, rule, tactics)]
raw = 0
for rule in sorted(Path(__file__).parent.glob("rules/*.yml")):
    text = rule.read_text()
    title = re.search(r"^title: (.+)$", text, re.M).group(1)
    level = re.search(r"^level: (\w+)", text, re.M).group(1)
    tactics = set(re.findall(r"attack\.([a-z]+(?:-[a-z]+)+|execution|persistence|discovery|stealth|impact|collection|exfiltration)\b", text))
    query = subprocess.run(["sigma", "convert", "-t", "opensearch_lucene", "-p", "sysmon",
                            "-p", "windows-logsources", str(rule)],
                           capture_output=True, text=True, check=True).stdout.strip().splitlines()[-1]
    for hit in search(query):
        raw += 1
        t = datetime.fromisoformat(hit["@timestamp"].replace("Z", "+00:00"))
        risk[hit.get("host.name", "?")].append((t, POINTS[level], title, tactics))

alerts = []
for host, events in risk.items():
    events.sort()
    start = 0
    for end in range(len(events)):          # sliding 24-hour window
        while events[end][0] - events[start][0] > WINDOW:
            start += 1
        win = events[start:end + 1]
        score = sum(e[1] for e in win)
        tactics = set().union(*(e[3] for e in win))
        if score >= THRESHOLD or len(tactics) >= 3:
            if alerts and alerts[-1][0] == host and alerts[-1][1] == win[0][0]:
                alerts[-1] = (host, win[0][0], score, tactics, win)  # same window grew
            else:
                alerts.append((host, win[0][0], score, tactics, win))

if "--json" in sys.argv:  # for lab/soc/playbook.py: the alerts as data
    json.dump([{"host": h, "first": win[0][0].isoformat(), "last": win[-1][0].isoformat(), "score": score,
                "tactics": sorted(tactics),
                "hits": [{"time": e[0].isoformat(), "points": e[1], "rule": e[2]} for e in win]}
               for h, first, score, tactics, win in alerts], sys.stdout, indent=1)
    sys.exit()
print(f"{raw} rule hits on {len(risk)} hosts -> {len(alerts)} risk alerts\n")
for host, first, score, tactics, win in alerts:
    print(f"{host}  score {score}  from {first:%Y-%m-%d %H:%M}  tactics: {', '.join(sorted(tactics))}")
    seen = defaultdict(int)
    for e in win:
        seen[(e[2], e[1])] += 1
    for (title, pts), n in seen.items():
        print(f"    +{pts * n:<4} {n} x {title}")
alerted = {(h, e[0], e[2]) for h, _, _, _, win in alerts for e in win}
below = [(h, e) for h, ev in risk.items() for e in ev if (h, e[0], e[2]) not in alerted]
if below:
    print("\nBelow the threshold, no alert (the risk events stay searchable for hunting):")
    for h, e in sorted(below, key=lambda x: x[1][0]):
        print(f"    {h:<13} {e[0]:%Y-%m-%d %H:%M}  +{e[1]:<4} {e[2]}")
