#!/usr/bin/env bash
# get-tools.sh: download UAC (Unix-like Artifacts Collector), the DFIR triage tool the
# lab collects evidence with. Pinned to a release and checked by SHA-256.
set -euo pipefail
cd "$(dirname "$0")"
UAC_VER=3.5.0
UAC_SHA=2c1aec27e5194453ed51e355a0c7c4bd1fe62274caca701f9b00be64544200bb
mkdir -p tools
if [ ! -d tools/uac ]; then
  tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
  curl -fsSL -o "$tmp/uac.tar.gz" "https://codeload.github.com/tclahr/uac/tar.gz/refs/tags/v${UAC_VER}"
  echo "${UAC_SHA}  ${tmp}/uac.tar.gz" | sha256sum -c --quiet
  tar -xzf "$tmp/uac.tar.gz" -C "$tmp"
  mv "$tmp/uac-${UAC_VER}" tools/uac
  echo "UAC ${UAC_VER} ready in tools/uac"
else
  echo "UAC already present in tools/uac"
fi
