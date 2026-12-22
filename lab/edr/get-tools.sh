#!/usr/bin/env bash
# get-tools.sh: download osquery and Velociraptor from their official GitHub releases
# into tools/ and check them against the hashes below (recorded when this lab was
# written). If a project re-publishes a release the hash changes: compare it with the
# project's release page before you trust the new file, then update the line here.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p tools
OSQ=5.25.0 VR=0.77.6
get() { [ -s "tools/$1" ] || curl -sSfL -o "tools/$1" "$2"; }
get osquery.deb "https://github.com/osquery/osquery/releases/download/$OSQ/osquery_$OSQ-1.linux_amd64.deb"
get velociraptor.gz "https://github.com/Velocidex/velociraptor/releases/download/v$VR/velociraptor-v$VR-linux-amd64.gz"
sha256sum -c --quiet <<SUMS
19ac8acca9097d9eed301abd2b56fb2329fc8d41c0d2905bea18240565576e6b  tools/osquery.deb
6ee4889530aa4fff2d333e6908d0fa67b72c40f6a95782d4d7721dd25c3fea49  tools/velociraptor.gz
SUMS
echo "tools ready: osquery $OSQ, velociraptor $VR"
