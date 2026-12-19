#!/usr/bin/env bash
# run.sh: record the lab traffic into out/lab.pcap (about 4 minutes), then stop the lab.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p out/certs
for n in web:www.shop.example c2:update.cdn-check.example; do
  [ -f "out/certs/${n%%:*}.crt" ] && continue
  docker run --rm -v "$PWD/out/certs:/c" nicolaka/netshoot openssl req -x509 -newkey rsa:2048 -nodes -days 30 \
    -subj "/CN=${n#*:}" -keyout "/c/${n%%:*}.key" -out "/c/${n%%:*}.crt" 2>/dev/null
done
rm -f out/lab.pcap
docker compose up -d
echo "Recording... the victim's script takes about 4 minutes."
docker compose wait victim >/dev/null || true
sleep 2
docker compose down -t 2 >/dev/null 2>&1
ls -l out/lab.pcap
