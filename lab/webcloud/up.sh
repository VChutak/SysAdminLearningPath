#!/usr/bin/env bash
# up.sh: start app, WAF and the replay container. The WAF runs nginx as an unprivileged
# user (UID 101), so the log directory must be writable by it.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p logs out && chmod 0777 logs
docker compose up -d "$@"
for i in $(seq 30); do curl -fs -o /dev/null -H 'Host: shop.example' -A healthcheck http://127.0.0.1:8080/ && break; sleep 1; done
docker compose ps --format '{{.Service}}\t{{.Status}}'
