# title: Serve a site from /srv on a custom port under SELinux
# machine: rhel
# needs: vm
setup() {
  setenforce 1
  mkdir -p /srv/web; echo "served under SELinux" > /srv/web/index.html
  semanage fcontext -d '/srv/web(/.*)?' 2>/dev/null; restorecon -RF /srv/web
  semanage port -d -t http_port_t -p tcp 8888 2>/dev/null
  firewall-cmd -q --permanent --remove-port=8888/tcp 2>/dev/null; firewall-cmd -q --reload
  printf 'server {\n    listen 8888;\n    root /srv/web;\n}\n' > /etc/nginx/conf.d/lab-web.conf
  systemctl enable -q nginx; systemctl restart nginx 2>/dev/null
  echo "nginx is configured to serve /srv/web on port 8888. It does not work yet; SELinux stays enforcing."
}
check() {
  t "SELinux is enforcing, now and after a reboot" bash -c "[ \"\$(getenforce)\" = Enforcing ] && grep -qx 'SELINUX=enforcing' /etc/selinux/config"
  t "port 8888 is labelled http_port_t (semanage port)" bash -c "semanage port -l | grep -E '^http_port_t' | grep -qw 8888"
  t "a persistent file-context rule covers /srv/web (semanage fcontext)" bash -c "semanage fcontext -l -C | grep -q '^/srv/web'"
  t "/srv/web/index.html carries httpd_sys_content_t" bash -c "ls -Z /srv/web/index.html | grep -q httpd_sys_content_t"
  t "nginx is running" systemctl is-active -q nginx
  t "curl http://localhost:8888/ returns the page" bash -c "curl -s --max-time 3 http://localhost:8888/ | grep -q 'served under SELinux'"
  t "port 8888/tcp is open in the permanent firewall" bash -c "firewall-cmd --permanent --list-ports | grep -qw 8888/tcp"
}
