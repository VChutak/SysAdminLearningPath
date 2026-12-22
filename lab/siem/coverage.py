"""coverage.py ATTACK.json: which ATT&CK techniques the rules in rules/ cover.

Reads the attack.* tags of every rule, looks each technique up in MITRE's current
Enterprise ATT&CK data (STIX JSON), and prints coverage per tactic. Also writes
coverage-layer.json, which ATT&CK Navigator opens as a heat map
(https://mitre-attack.github.io/attack-navigator/, "Open Existing Layer").
Get the data with:
  curl -sSfLo attack.json https://raw.githubusercontent.com/mitre-attack/attack-stix-data/master/enterprise-attack/enterprise-attack.json"""
import json, re, sys
from collections import defaultdict
from pathlib import Path

stix = json.load(open(sys.argv[1]))["objects"]
version = next(o["x_mitre_version"] for o in stix if o["type"] == "x-mitre-collection")
tactics = {o["x_mitre_shortname"]: o["name"] for o in stix if o["type"] == "x-mitre-tactic"}
tech = {}  # T1003.001 -> (name, [tactic shortnames])
for o in stix:
    if o["type"] == "attack-pattern" and not o.get("revoked") and not o.get("x_mitre_deprecated"):
        tid = next(r["external_id"] for r in o["external_references"] if r["source_name"] == "mitre-attack")
        tech[tid] = (o["name"], [p["phase_name"] for p in o.get("kill_chain_phases", [])])

covered = defaultdict(list)  # technique -> rule titles
unknown = []
for rule in sorted(Path(__file__).parent.glob("rules/*.yml")):
    text = rule.read_text()
    title = re.search(r"^title: (.+)$", text, re.M).group(1)
    for t in re.findall(r"attack\.(t\d{4}(?:\.\d{3})?)\b", text):
        t = t.upper()
        (covered[t] if t in tech else unknown).append(title if t in tech else f"{t} in {rule.name}")

print(f"ATT&CK Enterprise v{version}: {len(tech)} techniques and sub-techniques, "
      f"{len(covered)} covered by {len(list(Path(__file__).parent.glob('rules/*.yml')))} rules\n")
order = ["reconnaissance", "resource-development", "initial-access", "execution", "persistence",
         "privilege-escalation", "stealth", "defense-impairment", "credential-access", "discovery",
         "lateral-movement", "collection", "command-and-control", "exfiltration", "impact"]
for tac in [t for t in order if t in tactics] + [t for t in tactics if t not in order]:
    total = [t for t, (_, ph) in tech.items() if tac in ph]
    hit = sorted(t for t in covered if tac in tech[t][1])
    bar = "#" * len(hit)
    print(f"{tactics[tac]:<22} {len(hit):>2} of {len(total):<3} {bar}")
    for t in hit:
        print(f"{'':<26}{t} {tech[t][0]}")
if unknown:
    print("\nTags that are not current ATT&CK techniques (renamed, revoked or typos):")
    for u in unknown:
        print("  " + u)

layer = {"name": "lab rules", "versions": {"attack": version.split(".")[0], "layer": "4.5"},
         "domain": "enterprise-attack", "gradient": {"colors": ["#ffffff", "#66b1ff"], "minValue": 0, "maxValue": 2},
         "techniques": [{"techniqueID": t, "score": len(r), "comment": "; ".join(r)} for t, r in covered.items()]}
json.dump(layer, open(Path(__file__).parent / "coverage-layer.json", "w"), indent=1)
