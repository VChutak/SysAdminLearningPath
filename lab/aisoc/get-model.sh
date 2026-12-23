#!/usr/bin/env bash
# get-model.sh: download the local model the lab uses: Llama 3.2 3B Instruct, 4-bit
# (Q4_K_M, about 2 GB), as a GGUF file from Docker Hub's ai/ namespace. The file is
# checked against its registry digest. Llama 3.2 text models are under the Llama 3.2
# Community License (models/LICENSE after download): read it before you use the model
# for anything beyond this lab.
set -euo pipefail
cd "$(dirname "$0")"
REPO=ai/llama3.2
GGUF=sha256:91651317fc958f8e6b4f1414cd71e2529ad335b4a6af9c3add2f5f09c822fba0
LIC=sha256:0b4284c1f87029e67654c7953afa16279961632cf73dcfe33374c4c2f298fa35
mkdir -p models
token=$(curl -fsS "https://auth.docker.io/token?service=registry.docker.io&scope=repository:${REPO}:pull" | python3 -c 'import sys, json; print(json.load(sys.stdin)["token"])')
get(){ curl -fSL --progress-bar -H "Authorization: Bearer $token" -o "$2" "https://registry-1.docker.io/v2/${REPO}/blobs/$1"; }
if [ ! -f models/llama3.2-3b-q4km.gguf ]; then
  get "$GGUF" models/llama3.2-3b-q4km.gguf.part
  echo "${GGUF#sha256:}  models/llama3.2-3b-q4km.gguf.part" | sha256sum -c --quiet
  mv models/llama3.2-3b-q4km.gguf.part models/llama3.2-3b-q4km.gguf
fi
[ -f models/LICENSE ] || get "$LIC" models/LICENSE
echo "model ready: models/llama3.2-3b-q4km.gguf ($(du -h models/llama3.2-3b-q4km.gguf | cut -f1))"
