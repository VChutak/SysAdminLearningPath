#!/usr/bin/env bash
# scan.sh: run nmap from the scanner container, only after scope.py approves, and
# write every attempt (allowed or refused) to out/engagement.log with the time.
#   ./scan.sh 10.88.0.10 -sS -p- --open         ./scan.sh 10.88.0.10 -sV -p 22,80
# Output files: out/scan-HHMMSS.txt (nmap normal output).
set -uo pipefail
cd "$(dirname "$0")"; mkdir -p out
ts=$(date -u +%Y-%m-%dT%H:%M:%SZ)
if python3 scope.py "$@"; then
  out="out/scan-$(date -u +%H%M%S).txt"
  echo "$ts ALLOWED nmap $*" >> out/engagement.log
  docker exec purple-scanner nmap "$@" -oN - | tee "$out"
else
  echo "$ts REFUSED nmap $*" >> out/engagement.log
  exit 1
fi
