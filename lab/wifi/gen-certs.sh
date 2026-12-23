#!/usr/bin/env bash
# gen-certs.sh DIR: a small PKI for WPA-Enterprise. A lab CA signs the
# authentication server's certificate and alice's laptop certificate. A second,
# unrelated CA stands for "some other company's CA" in the wrong-CA test.
set -euo pipefail
d=${1:-/var/lab/certs}; mkdir -p "$d"; cd "$d"
s() { openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -keyout "$1.key" -out "$1.csr" -subj "$2" 2>/dev/null; }
ca() { openssl req -x509 -new -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -keyout "$1.key" -out "$1.pem" -days 3650 -subj "$2" 2>/dev/null; }
ca ca "/O=Lab Example/CN=Lab Wi-Fi CA"
ca other-ca "/O=Somebody Else/CN=Other CA"
s radius "/O=Lab Example/CN=radius.lab.example"
printf 'basicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:radius.lab.example\n' > srv.ext
openssl x509 -req -in radius.csr -CA ca.pem -CAkey ca.key -CAcreateserial -days 825 -extfile srv.ext -out radius.pem 2>/dev/null
s alice "/O=Lab Example/CN=alice-laptop.lab.example"
printf 'basicConstraints=CA:FALSE\nextendedKeyUsage=clientAuth\n' > cli.ext
openssl x509 -req -in alice.csr -CA ca.pem -CAkey ca.key -CAcreateserial -days 365 -extfile cli.ext -out alice.pem 2>/dev/null
rm -f ./*.csr ./*.ext
chmod 600 ./*.key
echo "certificates in $d: CA, server radius.lab.example, client alice-laptop"
