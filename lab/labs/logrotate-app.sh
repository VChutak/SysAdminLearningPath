# title: Rotate an application's logs
# machine: ubuntu
setup() {
  rm -f /etc/logrotate.d/myapp; rm -rf /var/log/myapp; mkdir -p /var/log/myapp
  for f in api worker; do seq 1 5000 | sed "s/^/$f line /" > /var/log/myapp/$f.log; done
}
check() {
  local c=/etc/logrotate.d/myapp
  t "/etc/logrotate.d/myapp covers /var/log/myapp/*.log" bash -c "grep -q '/var/log/myapp/\*.log' $c"
  t "daily, keep 14, compressed, no error if missing or empty" bash -c "for w in daily 'rotate 14' compress missingok notifempty; do grep -qw \"\$w\" $c || exit 1; done"
  t "logrotate accepts the file (logrotate -d)" bash -c "logrotate -d $c 2>&1 | grep -qv 'error'  && ! logrotate -d $c 2>&1 | grep -qi '^error'"
  t "a forced rotation works: api.log.1 or .gz appears" bash -c "logrotate -f -s /tmp/lab-lr.state $c && ls /var/log/myapp/api.log.1* >/dev/null 2>&1"
}
