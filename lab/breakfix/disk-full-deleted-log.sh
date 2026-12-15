# title: Disk full, but nothing big is there
# machine: ubuntu
# hint: In the lab the full filesystem is /var/log/orders. Compare df -h /var/log/orders with du -sh /var/log/orders: why would they disagree?
# hint: A deleted file keeps using space while a process holds it open. lsof +L1, or find /proc/*/fd -lname '*(deleted)'.
# hint: Restart the orders service to close the file, or truncate it through the descriptor: : > /proc/<pid>/fd/<n>. Then df again.
do_break() {
  mountpoint -q /var/log/orders || { mkdir -p /var/log/orders && mount -t tmpfs -o size=64m tmpfs /var/log/orders; }
  mkdir -p /opt/orders
  printf '#!/bin/bash\nexec 3>>/var/log/orders/orders.log\nwhile true; do echo "$(date) order processed" >&3; sleep 5; done\n' > /opt/orders/run.sh
  chmod 755 /opt/orders/run.sh
  printf '[Unit]\nDescription=Orders service\n\n[Service]\nExecStart=/opt/orders/run.sh\n\n[Install]\nWantedBy=multi-user.target\n' > /etc/systemd/system/orders.service
  systemctl daemon-reload
  systemctl restart orders
  sleep 1
  dd if=/dev/zero bs=1M count=58 status=none >> /var/log/orders/orders.log || true
  rm -f /var/log/orders/orders.log
  echo "In the lab the full filesystem is /var/log/orders (64 MB) instead of /."
}
verify() {
  t "/var/log/orders is less than half full" bash -c '[ "$(df --output=pcent /var/log/orders | tail -n1 | tr -dc 0-9)" -lt 50 ]'
  t "the orders service is running" systemctl is-active orders
  t "no deleted file under /var/log/orders is still held open" bash -c '! find /proc/[0-9]*/fd -lname "/var/log/orders/*(deleted)" 2>/dev/null | grep -q .'
}
