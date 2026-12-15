# title: Put nginx in front of an app
# machine: ubuntu
setup() {
  mkdir -p /srv/app && echo 'hello from the app' > /srv/app/index.html
  cat > /usr/lib/systemd/system/labapp.service <<'U'
[Service]
ExecStart=/usr/bin/python3 -m http.server 8081 --bind 127.0.0.1 --directory /srv/app
[Install]
WantedBy=multi-user.target
U
  systemctl daemon-reload; systemctl enable -q labapp; systemctl restart labapp
  [ -e /proc/net/if_inet6 ] || sed -i 's/^\(\s*listen \[::\]\)/# no IPv6 here: \1/' /etc/nginx/sites-available/default 2>/dev/null
  rm -f /etc/nginx/sites-enabled/app /etc/nginx/conf.d/app.conf; systemctl stop nginx 2>/dev/null; true
}
check() {
  t "nginx -t passes" nginx -t
  t "nginx is running and enabled" bash -c "systemctl is-active -q nginx && systemctl is-enabled -q nginx"
  t "http://localhost/ with Host: app.lab returns the app's page" bash -c "curl -s -H 'Host: app.lab' http://127.0.0.1/ | grep -q 'hello from the app'"
  t "the app itself still listens only on 127.0.0.1:8081" bash -c "ss -ltnH | grep -q '127.0.0.1:8081 '"
}
