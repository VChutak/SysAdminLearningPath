#!/usr/bin/env bash
# get-data.sh: download the CloudTrail recording used by ct.py into cloudtrail/.
# OTRF Security Datasets SDAWS-200914011940 "AWS Cloud Bank Breach S3" (MIT licence):
# a misconfigured nginx reverse proxy on EC2 lets an outsider read the instance role's
# credentials from the metadata service; the credentials are then used to copy an S3
# bucket. Source addresses in the recording are anonymised to 1.2.3.4.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p cloudtrail
URL=https://raw.githubusercontent.com/OTRF/Security-Datasets/master/datasets/atomic/aws/collection/ec2_proxy_s3_exfiltration.zip
SHA=83cc349afa5672ae46fc38a824946b470f2f3fa39f22889b59dce9fda43fe74d
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
curl -fsSL -o "$tmp/ds.zip" "$URL"
echo "$SHA  $tmp/ds.zip" | sha256sum -c --quiet
python3 -I -c 'import sys, zipfile; z = zipfile.ZipFile(sys.argv[1]); n = z.namelist()[0]; open(sys.argv[2], "wb").write(z.read(n)); print(n)' "$tmp/ds.zip" cloudtrail/events.jsonl
echo "cloudtrail/events.jsonl: $(wc -l < cloudtrail/events.jsonl) events"
