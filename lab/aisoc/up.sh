#!/usr/bin/env bash
# up.sh: start Ollama and register the local model as "soc-triage".
set -euo pipefail
cd "$(dirname "$0")"
[ -f models/llama3.2-3b-q4km.gguf ] || ./get-model.sh
docker compose up -d 2>&1 | grep -v "^ *\(Container\|Network\|Volume\)" || true
for i in $(seq 30); do curl -fs http://127.0.0.1:11434/api/version >/dev/null && break; sleep 1; done
docker exec aisoc-ollama ollama create soc-triage -f /models/Modelfile >/dev/null 2>&1
docker exec aisoc-ollama ollama list
