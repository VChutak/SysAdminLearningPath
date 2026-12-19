#!/usr/bin/env bash
# suricata.sh: run Suricata on out/lab.pcap with local.rules; alerts go to out/suricata/eve.json
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p out/suricata && rm -f out/suricata/*
docker run --rm -v "$PWD:/lab" jasonish/suricata:7.0 \
  -r /lab/out/lab.pcap -S /lab/local.rules -l /lab/out/suricata -k none \
  --set "vars.address-groups.HOME_NET=[172.28.0.0/24]"
jq -r 'select(.event_type=="alert") | .alert.signature' out/suricata/eve.json | sort | uniq -c
