# title: Make curl trust a server's certificate
# machine: ubuntu
setup() {
  mkdir -p /root/answers /etc/lab-tls; rm -f /root/answers/tls.txt
  sed -i '/shop\.lab/d' /etc/hosts
  rm -f /usr/local/share/ca-certificates/*shop* /usr/local/share/ca-certificates/*lab*; update-ca-certificates --fresh >/dev/null 2>&1
  local days=$((RANDOM % 60 + 20))
  openssl req -x509 -newkey rsa:2048 -nodes -keyout /etc/lab-tls/key.pem -out /etc/lab-tls/cert.pem -days $days \
    -subj "/CN=shop.lab" -addext "subjectAltName=DNS:shop.lab,DNS:www.shop.lab" 2>/dev/null
  chmod 600 /etc/lab-tls/key.pem
  date -u -d "$(openssl x509 -noout -enddate -in /etc/lab-tls/cert.pem | cut -d= -f2)" +%F > "$LAB_STATE/tls-trust"
  printf '[Unit]\nDescription=shop over TLS\n\n[Service]\nExecStart=/usr/bin/openssl s_server -quiet -accept 14443 -cert /etc/lab-tls/cert.pem -key /etc/lab-tls/key.pem -www\n\n[Install]\nWantedBy=multi-user.target\n' > /usr/lib/systemd/system/shop-tls.service
  systemctl daemon-reload; systemctl enable -q shop-tls; systemctl restart shop-tls
}
check() {
  t "shop.lab resolves to this machine" bash -c "getent hosts shop.lab | grep -qE '^(127\.|::1)'"
  t "curl https://shop.lab:14443/ works with no -k and no --cacert" curl -sS --max-time 5 -o /dev/null https://shop.lab:14443/
  t "the certificate is trusted through the system store (/usr/local/share/ca-certificates)" bash -c "ls /usr/local/share/ca-certificates/ | grep -q '\.crt\$'"
  t "/root/answers/tls.txt: the date the certificate expires, as YYYY-MM-DD" bash -c "[ \"\$(head -1 /root/answers/tls.txt | tr -d ' ')\" = \"\$(cat $LAB_STATE/tls-trust)\" ]"
}
