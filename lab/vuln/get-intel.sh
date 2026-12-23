#!/usr/bin/env bash
# get-intel.sh: download the threat intelligence prioritise.py uses, into intel/.
#   kev.json   CISA Known Exploited Vulnerabilities (official mirror on CISA's GitHub)
#   epss.csv   FIRST EPSS scores for every CVE, published daily
# Both change daily: re-run before each prioritisation.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p intel
curl -fsSL -o intel/kev.json https://raw.githubusercontent.com/cisagov/kev-data/develop/known_exploited_vulnerabilities.json
echo "KEV: $(jq -r '"\(.count) entries, version \(.catalogVersion)"' intel/kev.json)"
curl -fsSL https://epss.empiricalsecurity.com/epss_scores-current.csv.gz | gunzip > intel/epss.csv
echo "EPSS: $(head -1 intel/epss.csv)"
