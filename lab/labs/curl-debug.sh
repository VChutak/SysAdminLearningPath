# title: Debug HTTP with curl
# machine: ubuntu
setup() {
  mkdir -p /srv/site/new /root/answers; echo new > /srv/site/new/index.html; rm -f /root/answers/http.txt
  cat > /etc/nginx/conf.d/lab-curl.conf <<'N'
server {
  listen 8082;
  root /srv/site;
  location = /old { return 301 /new/; }
  location /admin { return 403; }
  location /api { add_header X-Lab-Version 7.3; return 200 'ok'; }
}
N
  [ -e /proc/net/if_inet6 ] || sed -i 's/^\(\s*listen \[::\]\)/# no IPv6 here: \1/' /etc/nginx/sites-available/default 2>/dev/null
  nginx -t -q && systemctl enable -q nginx && systemctl restart nginx
}
check() {
  t "line 1: the status code of http://localhost:8082/old" bash -c "[ \"\$(sed -n 1p /root/answers/http.txt)\" = 301 ]"
  t "line 2: where it redirects to (the full Location value)" bash -c "[ \"\$(sed -n 2p /root/answers/http.txt)\" = \"\$(curl -sI http://localhost:8082/old | awk -F': ' 'tolower(\$1)==\"location\"{print \$2}' | tr -d '\\r')\" ]"
  t "line 3: the status code of /admin" bash -c "[ \"\$(sed -n 3p /root/answers/http.txt)\" = 403 ]"
  t "line 4: the value of the X-Lab-Version header on /api" bash -c "[ \"\$(sed -n 4p /root/answers/http.txt)\" = 7.3 ]"
}
