# title: A cron job that works in your shell but not in cron
# machine: ubuntu
setup() {
  mkdir -p /opt/tools/bin; rm -f /var/log/disk-report.log
  printf '#!/bin/bash\ndf -h / | tail -1\n' > /opt/tools/bin/diskreport; chmod 755 /opt/tools/bin/diskreport
  echo 'export PATH=$PATH:/opt/tools/bin' > /etc/profile.d/tools.sh
  echo '* * * * * diskreport >> /var/log/disk-report.log' | crontab -
}
check() {
  t "root's crontab still runs diskreport every minute" bash -c "crontab -l | grep -v '^#' | grep -q '^\\* \\* \\* \\* \\*.*diskreport'"
  t "the job now writes to /var/log/disk-report.log (wait up to a minute)" bash -c "grep -q '/' /var/log/disk-report.log 2>/dev/null"
  t "errors go to the log too (2>&1)" bash -c "crontab -l | grep diskreport | grep -q '2>&1'"
}
