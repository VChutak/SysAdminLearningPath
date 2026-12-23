#!/usr/bin/env bash
# posture.sh DIR: scan Terraform in DIR for cloud misconfigurations with Trivy (offline,
# using the checks built into the binary) and print one line per failed check.
# Uses the Trivy from the S08 lab (../vuln/get-tools.sh) or one on your PATH.
set -euo pipefail
cd "$(dirname "$0")"
T=../vuln/tools/trivy; [ -x "$T" ] || T=trivy
"$T" config --quiet --skip-version-check --disable-telemetry --skip-check-update \
  --cache-dir "${TMPDIR:-/tmp}/trivy-config-cache" --format json "${1:-iac/before}" \
| jq -r '[.Results[]? | .Misconfigurations[]? | select(.Status=="FAIL")] as $m
  | ($m | sort_by({"CRITICAL":0,"HIGH":1,"MEDIUM":2,"LOW":3}[.Severity]) | .[]
     | "\(.Severity[0:4])\t\(.ID)\t\(.CauseMetadata.Resource // "-")\t\(.Title[0:66])"),
    "", "\($m|length) failed checks: " + ([ "CRITICAL","HIGH","MEDIUM","LOW" ] | map(. as $s | "\($s)=\([$m[]|select(.Severity==$s)]|length)") | join(" "))' \
| awk -F'\t' '{ if (NF>1) printf "%-4s  %-8s  %-41s  %s\n", $1, $2, $3, $4; else print }'
# Findings accepted with an inline "#trivy:ignore:ID" comment are not reported above; list
# them, so an accepted risk never disappears from view.
acc=$(grep -rn --include='*.tf' 'trivy:ignore:' "${1:-iac/before}" || true)
[ -z "$acc" ] || { echo "accepted inline:"; echo "$acc" | sed -E 's/^([^:]+):([0-9]+):[[:space:]]*#trivy:ignore:/  \1:\2  /'; }
