"""playbook.py: a small SOAR playbook. Risk alerts in, enriched cases out.

    python3 ../siem/risk.py --json > alerts.json
    python3 playbook.py alerts.json            # writes cases/CASE-*.md, prints the queue

For each alert, the steps a SOAR platform (Splunk SOAR, Sentinel playbooks, Tines,
Shuffle, TheHive with Cortex) would automate:
  1. enrich: asset and owner, remote logons into the host, outbound connections,
     each destination checked against the internal intel list (context/)
  2. score: severity from the risk score, the asset's criticality and intel hits
  3. decide: what the playbook may do alone (open the case, add evidence, notify)
     and what needs a person (isolating a host, disabling an account)
  4. write the case with a timeline for the analyst
Containment is only ever proposed, never done: a wrong isolation stops the business.
Needs lab/siem running and loaded."""
import csv, json, sys, urllib.request
from datetime import datetime, timedelta
from pathlib import Path

HERE = Path(__file__).parent
ASSETS = {r["host"].upper(): r for r in csv.DictReader(open(HERE / "context/assets.csv"))}
BY_IP = {r["ip"]: h for h, r in ASSETS.items()}
INTEL = {r["indicator"].lower(): r for r in csv.DictReader(open(HERE / "context/intel.csv"))}
LEVELS = ["low", "medium", "high", "critical"]
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

def search(host, start, end, query, fields):
    body = {"size": 200, "sort": [{"@timestamp": "asc"}], "_source": ["@timestamp"] + fields,
            "query": {"bool": {"filter": [{"term": {"host.name": host}},
                                          {"range": {"@timestamp": {"gte": start, "lte": end}}},
                                          {"query_string": {"query": query}}]}}}
    req = urllib.request.Request("http://localhost:9200/logs-windows/_search", json.dumps(body).encode(),
                                 {"Content-Type": "application/json"})
    return [h["_source"] for h in json.load(opener.open(req))["hits"]["hits"]]

def run(alert, n):
    host = alert["host"]
    first, last = datetime.fromisoformat(alert["first"]), datetime.fromisoformat(alert["last"])
    start, end = (first - timedelta(hours=1)).isoformat(), (last + timedelta(hours=1)).isoformat()
    asset = ASSETS.get(host, {"role": "unknown", "owner": "unknown", "criticality": "high", "notes": "not in inventory"})
    log = [f"enrich: asset {asset['role']}, criticality {asset['criticality']}"]

    logons = [e for e in search(host, start, end, "EventID:4624 AND LogonType:(3 OR 10)", ["TargetUserName", "IpAddress", "LogonType"])
              if not e.get("TargetUserName", "").endswith("$") and e.get("IpAddress") not in ("-", "::1", "127.0.0.1")]
    conns = search(host, start, end, 'EventID:3 AND Initiated:"true"', ["process.executable", "DestinationIp", "DestinationPort"])
    dests = sorted({c["DestinationIp"] for c in conns})
    hits = [(ip, INTEL[ip.lower()]) for ip in dests if ip.lower() in INTEL]
    log.append(f"enrich: {len(logons)} remote logons, {len(conns)} outbound connections to {len(dests)} addresses, {len(hits)} intel matches")

    sev = 2 if alert["score"] >= 250 else 1
    sev += asset["criticality"] == "critical"
    sev += any(h[1]["confidence"] == "high" for h in hits)
    sev = LEVELS[min(sev, 3)]
    log.append(f"score: risk {alert['score']} + criticality {asset['criticality']} + {len(hits)} intel matches -> {sev}")

    auto = ["open case", "attach timeline and enrichment", f"notify on-call ({sev})"]
    human = []
    if hits:
        human.append(f"isolate {host} with the EDR (C2 contact with a known server)")
        human.append("block " + ", ".join(h[0] for h in hits) + " at the proxy and firewall")
    for e in logons:
        human.append(f"check with the owner of account {e['TargetUserName']} whether the logon from {e['IpAddress']} ({BY_IP.get(e['IpAddress'], 'unknown host')}) was them; reset the password if not")
    if asset["criticality"] == "critical":
        human.append("escalate to L2 now: Tier 0 asset")
    log.append(f"decide: {len(auto)} automatic actions, {len(human)} need a person")

    timeline = [(h["time"], f"ALERT RULE  {h['rule']} (+{h['points']})") for h in alert["hits"]]
    timeline += [(e["@timestamp"], f"LOGON       type {e['LogonType']} {e['TargetUserName']} from {e['IpAddress']} ({BY_IP.get(e['IpAddress'], '?')})") for e in logons]
    timeline += [(c["@timestamp"], f"CONNECTION  {c['process.executable'].split(chr(92))[-1]} -> {c['DestinationIp']}:{c['DestinationPort']}"
                  + ("  [INTEL: " + INTEL[c['DestinationIp'].lower()]["description"] + "]" if c["DestinationIp"].lower() in INTEL else ""))
                 for c in conns if c["DestinationIp"] in dict(hits) or c["DestinationIp"] not in BY_IP]
    timeline.sort()

    cid = f"CASE-{n:04d}"
    md = [f"# {cid}: {host}, {', '.join(alert['tactics'])}", "",
          f"- Severity: **{sev}** | Status: new | Owner: unassigned",
          f"- Asset: {host}, {asset['role']}, owner {asset['owner']}, criticality {asset['criticality']}. {asset['notes']}",
          f"- Risk score {alert['score']}, first rule hit {first:%Y-%m-%d %H:%M:%S} UTC, last {last:%H:%M:%S}", "",
          "## Timeline (UTC)", "", "```text"] + [f"{t[:19].replace('T', ' ')}  {s}" for t, s in timeline] + ["```", "",
          "## Done by the playbook", ""] + [f"- {a}" for a in auto] + ["",
          "## Needs an analyst decision", ""] + [f"- [ ] {h}" for h in human] + ["",
          "## Analyst notes", "", "Verdict (true positive / benign true positive / false positive), what happened, what was done, why.", ""]
    (HERE / "cases").mkdir(exist_ok=True)
    (HERE / "cases" / f"{cid}.md").write_text("\n".join(md))
    return cid, host, sev, len(human), log

alerts = json.load(open(sys.argv[1]))
order = {s: i for i, s in enumerate(LEVELS)}
results = [run(a, i + 1) for i, a in enumerate(alerts)]
for cid, host, sev, nh, log in results:
    print(f"{cid}  {host}")
    for line in log:
        print("    " + line)
print("\nQueue, most severe first:")
for cid, host, sev, nh, _ in sorted(results, key=lambda r: -order[r[2]]):
    print(f"  {sev:<9} {cid}  {host:<13} {nh} decisions waiting")
