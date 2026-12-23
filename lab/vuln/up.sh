#!/usr/bin/env bash
# up.sh: download Trivy and its database, the KEV and EPSS data, then build and start the estate.
set -euo pipefail
cd "$(dirname "$0")"
./get-tools.sh
./get-intel.sh
mkdir -p out
docker compose up -d --build
docker compose ps --format '{{.Service}}\t{{.Status}}'
