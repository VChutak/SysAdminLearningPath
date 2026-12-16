# title: The log is rotated, but stays empty
# machine: ubuntu
# hint: Look at what the orders service actually has open: ls -l /proc/$(systemctl show -P MainPID orders)/fd, or lsof -p with that PID.
# hint: logrotate renamed app.log to app.log.1. A renamed file keeps its inode, so the process holding it open keeps writing there. Who tells the app to reopen its log?
# hint: Either add copytruncate to /etc/logrotate.d/orders, or a postrotate that restarts or signals the service (the service reopens its log on SIGHUP: systemctl kill -s HUP orders). Then logrotate -f /etc/logrotate.d/orders and watch app.log grow.
do_break() {
  systemctl stop orders 2>/dev/null; rm -rf /var/log/orders /opt/orders; mkdir -p /var/log/orders /opt/orders
  cat > /opt/orders/orders.py <<'P'
import signal, time
path = "/var/log/orders/app.log"
f = open(path, "a", buffering=1)
def reopen(*_):
    global f
    f.close(); f = open(path, "a", buffering=1)
signal.signal(signal.SIGHUP, reopen)
n = 0
while True:
    n += 1; f.write(f"{time.strftime('%H:%M:%S')} order {n} processed\n"); time.sleep(1)
P
  printf '[Unit]\nDescription=Orders worker\n\n[Service]\nExecStart=/usr/bin/python3 /opt/orders/orders.py\nRestart=always\n\n[Install]\nWantedBy=multi-user.target\n' > /etc/systemd/system/orders.service
  printf '/var/log/orders/app.log {\n    daily\n    rotate 7\n    missingok\n    notifempty\n    create 0640 root root\n}\n' > /etc/logrotate.d/orders
  systemctl daemon-reload; systemctl enable -q --now orders; sleep 3
  logrotate -f /etc/logrotate.d/orders; sleep 2
}
verify() {
  # shellcheck disable=SC2329  # called through t below
  grows() { local a; a=$(stat -c %s /var/log/orders/app.log 2>/dev/null || echo 0); sleep 3; [ "$(stat -c %s /var/log/orders/app.log)" -gt "$a" ]; }
  t "orders.service is running" systemctl is-active -q orders
  t "app.log is being written to now" bash -c "$(declare -f grows); grows"
  t "after another forced rotation, the new app.log still grows" bash -c "$(declare -f grows); logrotate -f /etc/logrotate.d/orders && sleep 1 && grows"
  t "the fix is in the logrotate config (copytruncate or a postrotate)" grep -qE 'copytruncate|postrotate' /etc/logrotate.d/orders
}
