#!/usr/bin/env bash
# get-tools.sh: download Trivy into tools/ and its vulnerability database into tools/cache.
# The release is checked against its published SHA-256, and against its Sigstore
# signature when cosign is installed. Trivy's own release pipeline was compromised in
# March 2026 (CVE-2026-33634): pin versions, verify, and never pipe an installer to sh.
set -euo pipefail
cd "$(dirname "$0")"
V=0.77.0
SHA=c9504e6ff8184b91e8e7266c84ad8538f76347f1e5488e07cb083855883cd9a6
URL=https://github.com/aquasecurity/trivy/releases/download/v$V
mkdir -p tools/cache
if [ ! -x tools/trivy ] || ! tools/trivy --version 2>/dev/null | grep -q "Version: $V"; then
  tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
  curl -fsSL -o "$tmp/trivy.tgz" "$URL/trivy_${V}_Linux-64bit.tar.gz"
  echo "$SHA  $tmp/trivy.tgz" | sha256sum -c --quiet
  if command -v cosign >/dev/null; then
    curl -fsSL -o "$tmp/trivy.tgz.sigstore.json" "$URL/trivy_${V}_Linux-64bit.tar.gz.sigstore.json"
    cosign verify-blob --bundle "$tmp/trivy.tgz.sigstore.json" \
      --certificate-identity-regexp '^https://github.com/aquasecurity/trivy/' \
      --certificate-oidc-issuer https://token.actions.githubusercontent.com "$tmp/trivy.tgz"
  else
    echo "cosign not installed: checked the SHA-256 only (see the README to verify the signature)"
  fi
  tar -xzf "$tmp/trivy.tgz" -C tools trivy
fi
tools/trivy --version | head -1
# The database is rebuilt every few hours; refresh it before each scan day.
tools/trivy image --download-db-only --cache-dir tools/cache --quiet
echo "database: $(tools/trivy version --cache-dir tools/cache --format json | jq -r '.VulnerabilityDB.UpdatedAt')"
