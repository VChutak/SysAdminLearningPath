# title: Issue a certificate from a CA and serve the full chain
# machine: ubuntu
setup() {
  rm -rf /etc/lab-ca /etc/ssl/lab /etc/nginx/conf.d/secure.conf; mkdir -p /etc/lab-ca /etc/ssl/lab; cd /etc/lab-ca || return
  rm -f /usr/local/share/ca-certificates/lab-root.crt
  sed -i '/secure\.lab/d' /etc/hosts; echo '127.0.0.1 secure.lab www.secure.lab' >> /etc/hosts
  openssl req -x509 -newkey rsa:2048 -nodes -keyout root.key -out root.pem -days 3650 -subj "/CN=Lab Root CA" 2>/dev/null
  openssl req -newkey rsa:2048 -nodes -keyout int.key -out int.csr -subj "/CN=Lab Issuing CA" 2>/dev/null
  printf 'basicConstraints=critical,CA:TRUE,pathlen:0\nkeyUsage=critical,keyCertSign,cRLSign\n' > int.ext
  openssl x509 -req -in int.csr -CA root.pem -CAkey root.key -CAcreateserial -out int.pem -days 1825 -extfile int.ext 2>/dev/null
  chmod 600 ./*.key; rm -f int.csr int.ext
  cp root.pem /usr/local/share/ca-certificates/lab-root.crt; update-ca-certificates >/dev/null 2>&1
  [ -e /proc/net/if_inet6 ] || sed -i 's/^\(\s*listen \[::\]\)/# no IPv6 here: \1/' /etc/nginx/sites-available/default 2>/dev/null
  systemctl enable -q nginx; systemctl restart nginx
  echo "The issuing CA is /etc/lab-ca/int.pem with key int.key. Only the root CA is in the trust store."
}
check() {
  local k=/etc/ssl/lab/secure.key c=/etc/ssl/lab/secure.pem
  t "the private key $k is mode 600" bash -c "[ \"\$(stat -c %a $k)\" = 600 ]"
  t "the certificate $c matches that key" bash -c "[ \"\$(openssl x509 -in $c -noout -pubkey)\" = \"\$(openssl pkey -in $k -pubout)\" ]"
  t "it was issued by Lab Issuing CA" bash -c "openssl x509 -in $c -noout -issuer | grep -q 'Lab Issuing CA'"
  t "its SANs are secure.lab and www.secure.lab" bash -c "s=\$(openssl x509 -in $c -noout -ext subjectAltName); grep -q 'DNS:secure.lab' <<<\"\$s\" && grep -q 'DNS:www.secure.lab' <<<\"\$s\""
  t "it is valid for at most 397 days" bash -c "nb=\$(date -d \"\$(openssl x509 -in $c -noout -startdate | cut -d= -f2)\" +%s); na=\$(date -d \"\$(openssl x509 -in $c -noout -enddate | cut -d= -f2)\" +%s); [ \$(( (na - nb) / 86400 )) -le 397 ]"
  t "nginx serves it on 8443 with the intermediate (2 certificates in the chain)" bash -c "[ \$(echo | openssl s_client -connect 127.0.0.1:8443 -servername secure.lab -showcerts 2>/dev/null | grep -c 'BEGIN CERTIFICATE') -eq 2 ]"
  t "curl https://secure.lab:8443/ works with no -k" curl -sS --max-time 5 -o /dev/null https://secure.lab:8443/
}
