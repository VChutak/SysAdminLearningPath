#!/usr/bin/env bash
# get-attack.sh: download MITRE ATT&CK Enterprise (release v20.1, from the mitre/cti
# repository on GitHub) and keep a small table of technique IDs: data/attack.tsv with
# ID, name, and whether the technique is revoked or deprecated. verify.py and
# grade.py check every technique ID the model names against this table.
set -euo pipefail
cd "$(dirname "$0")"
TAG='ATT%26CK-v20.1'
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
curl -fsSL -o "$tmp/enterprise-attack.json" "https://raw.githubusercontent.com/mitre/cti/${TAG}/enterprise-attack/enterprise-attack.json"
python3 -I - "$tmp/enterprise-attack.json" data/attack.tsv <<'PY'
import json, sys
bundle = json.load(open(sys.argv[1]))
rows = []
for o in bundle["objects"]:
    if o.get("type") != "attack-pattern": continue
    ext = next((r for r in o.get("external_references", []) if r.get("source_name") == "mitre-attack"), None)
    if not ext: continue
    state = "revoked" if o.get("revoked") else "deprecated" if o.get("x_mitre_deprecated") else "active"
    rows.append((ext["external_id"], o["name"], state))
rows.sort()
with open(sys.argv[2], "w") as f:
    f.write("id\tname\tstate\n")
    for r in rows: f.write("\t".join(r) + "\n")
print(f"{len(rows)} techniques ({sum(r[2] == 'active' for r in rows)} active) -> {sys.argv[2]}")
PY
