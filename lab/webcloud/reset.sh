#!/usr/bin/env bash
# reset.sh: empty the WAF logs and restart the WAF and app (keeps its settings from the environment).
set -euo pipefail
cd "$(dirname "$0")"
docker compose stop waf app >/dev/null 2>&1
rm -f logs/*.log logs/*.json logs/*.jsonl
./up.sh waf app >/dev/null 2>&1
echo "logs emptied, WAF restarted (PARANOIA=${PARANOIA:-1} RULE_ENGINE=${RULE_ENGINE:-On} TUNING=${TUNING:-tuning-off} HEADERS=${HEADERS:-headers-off})"
