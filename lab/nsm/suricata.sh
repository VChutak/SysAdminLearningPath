#!/usr/bin/env bash
# suricata.sh [et]: run Suricata on out/lab.pcap; alerts go to out/suricata/eve.json
#   ./suricata.sh       only the lab's local.rules
#   ./suricata.sh et    also download ET Open with suricata-update (internet needed) and run it all
# Set EXTERNAL_NET=any to make ET's "inbound" rules match traffic inside the lab.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p out/suricata && rm -f out/suricata/*
rules=/lab/local.rules
if [ "${1:-}" = et ]; then
  mkdir -p out/et
  # ET_URL lets you point at a downloaded copy: ET_URL=file:///lab/emerging.rules.tar.gz
  docker run --rm -v "$PWD:/lab" -v "$PWD/out/et:/var/lib/suricata" jasonish/suricata:7.0 \
    suricata-update --no-test --no-reload ${ET_URL:+--url "$ET_URL"} 2>&1 | grep -i -e "writing rules" -e error || true
  cat out/et/rules/suricata.rules local.rules > out/et/all.rules
  rules=/lab/out/et/all.rules
fi
docker run --rm -v "$PWD:/lab" jasonish/suricata:7.0 \
  -r /lab/out/lab.pcap -S "$rules" -l /lab/out/suricata -k none \
  --set "vars.address-groups.HOME_NET=[172.28.0.0/24]" \
  ${EXTERNAL_NET:+--set "vars.address-groups.EXTERNAL_NET=$EXTERNAL_NET"} >/dev/null 2>&1
jq -r 'select(.event_type=="alert") | "\(.alert.signature_id) \(.alert.signature)"' out/suricata/eve.json | sort | uniq -c | sort -rn
