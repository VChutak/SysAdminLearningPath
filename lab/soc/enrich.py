"""enrich.py: add context to the entities in an alert, the way a SOC platform does.

    python3 enrich.py host:WORKSTATION6 user:pgustavo ip:10.10.10.5 ip:172.18.39.5 technique:T1569.002

For each entity: what the asset and user inventories say, whether the internal
threat-intelligence list knows it (with confidence, TLP and expiry), whether an IP
is internal, which ATT&CK technique an ID means, and, from the SIEM, how many hosts
and events have seen it (a "sighting" check). Context files are in context/; they
are lab data written for this exercise. Needs lab/siem running for sightings."""
import csv, ipaddress, json, sys, urllib.request
from datetime import date
from pathlib import Path

HERE = Path(__file__).parent
load = lambda name: list(csv.DictReader(open(HERE / "context" / name)))
ASSETS = {r["host"].upper(): r for r in load("assets.csv")}
BY_IP = {r["ip"]: r for r in ASSETS.values()}
USERS = {r["user"].lower(): r for r in load("users.csv")}
INTEL = {r["indicator"].lower(): r for r in load("intel.csv")}
TODAY = date.fromisoformat(sys.argv.pop(sys.argv.index("--today") + 1)) if "--today" in sys.argv else date.today()
if "--today" in sys.argv: sys.argv.remove("--today")
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

def siem(query_field, value):
    body = {"size": 0, "query": {"term": {query_field: value}},
            "aggs": {"hosts": {"terms": {"field": "host.name", "size": 10}},
                     "first": {"min": {"field": "@timestamp"}}, "last": {"max": {"field": "@timestamp"}}}}
    req = urllib.request.Request("http://localhost:9200/logs-windows/_search", json.dumps(body).encode(),
                                 {"Content-Type": "application/json"})
    try:
        r = json.load(opener.open(req, timeout=5))
    except OSError:
        return "SIEM not reachable"
    n = r["hits"]["total"]["value"]
    if not n:
        return "no events"
    hosts = ", ".join(b["key"].upper() for b in r["aggregations"]["hosts"]["buckets"])
    a = r["aggregations"]
    return f"{n} events on {hosts}, {a['first']['value_as_string'][:16]} to {a['last']['value_as_string'][:16]}"

def intel(value):
    r = INTEL.get(value.lower())
    if not r:
        return None
    expired = r["expires"] and date.fromisoformat(r["expires"]) < TODAY
    return (f"{r['description']} | confidence {r['confidence']}, {r['tlp']}, source: {r['source']}"
            + (f" | EXPIRED {r['expires']}: re-check before trusting" if expired else ""))

def attack(tid):
    f = HERE.parent / "siem" / "data" / "attack.json"
    for o in json.load(open(f))["objects"]:
        if o.get("type") == "attack-pattern" and not o.get("revoked") and any(
                ref.get("external_id") == tid for ref in o.get("external_references", [])):
            tactics = ", ".join(p["phase_name"] for p in o.get("kill_chain_phases", []))
            return f"{o['name']} ({tactics})"
    return "unknown or revoked ID"

for ent in sys.argv[1:]:
    kind, value = ent.split(":", 1) if ":" in ent and not ent.startswith("/") else ("indicator", ent)
    print(f"\n{kind}: {value}")
    if kind == "host":
        a = ASSETS.get(value.upper())
        print("  asset:   ", f"{a['role']}, {a['os']}, owner {a['owner']}, criticality {a['criticality']}. {a['notes']}" if a else "NOT IN INVENTORY (unknown device?)")
        print("  SIEM:    ", siem("host.name", value))
    elif kind == "user":
        u = USERS.get(value.lower())
        print("  user:    ", f"{u['name']}, {u['title']}, {u['department']}; admin: {u['admin']}; MFA: {u['mfa']}; manager {u['manager']}. {u['notes']}" if u else "NOT IN DIRECTORY")
        print("  SIEM:    ", siem("user.name", value))
    elif kind == "ip":
        ip = ipaddress.ip_address(value)
        where = "internal" if ip.is_private else "public"
        a = BY_IP.get(value)
        print("  address: ", f"{where}" + (f", belongs to {[h for h, r in ASSETS.items() if r is a][0]} ({a['role']})" if a else (", not in the asset inventory" if ip.is_private else "")))
        print("  intel:   ", intel(value) or "no match")
        print("  SIEM:    ", siem("DestinationIp", value) if not a else siem("IpAddress", value) + " (as logon source)")
    elif kind == "technique":
        print("  ATT&CK:  ", attack(value))
    else:
        print("  intel:   ", intel(value) or "no match")
