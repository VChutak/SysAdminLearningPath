#!/usr/bin/env bash
# zeek.sh: run Zeek on out/lab.pcap; JSON logs go to out/zeek/
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p out/zeek && rm -f out/zeek/*.log
docker run --rm -v "$PWD/out:/out" -w /out/zeek zeek/zeek:lts zeek -C -r /out/lab.pcap LogAscii::use_json=T
wc -l out/zeek/*.log
