# title: The nightly report never arrives
# machine: ubuntu
# hint: In the lab the job runs every minute, so you can watch it. Where does cron log? journalctl -u cron (cronie on RHEL) shows each run and whether it failed.
# hint: Run the job's command exactly as cron would: env -i /bin/sh -c '<the command>' as ana. Then read man 5 crontab about the % character.
# hint: Two problems: % must be written \% in a crontab line, and cron's PATH does not include /usr/local/pgsql/bin. Fix both, then wait a minute for the next run.
do_break() {
  id ana >/dev/null 2>&1 || useradd -m -s /bin/bash ana
  mkdir -p /usr/local/pgsql/bin /home/ana/bin
  printf '#!/bin/sh\necho "report rows: 42"\n' > /usr/local/pgsql/bin/psql
  chmod 755 /usr/local/pgsql/bin/psql
  printf '#!/bin/bash\n# nightly report\npsql -c "select count(*) from orders"\n' > /home/ana/bin/report.sh
  chmod 755 /home/ana/bin/report.sh
  chown -R ana:ana /home/ana/bin
  rm -f /tmp/report-*.log
  # restart first: cron ignores a crontab saved in the same second it started
  systemctl restart cron 2>/dev/null || systemctl restart crond
  sleep 1
  printf '* * * * * /home/ana/bin/report.sh > /tmp/report-$(date +%%F).log\n' | crontab -u ana -
  grep -q pgsql /home/ana/.bashrc || echo 'export PATH=$PATH:/usr/local/pgsql/bin' >> /home/ana/.bashrc
  echo "In the lab the job runs every minute (in the ticket it was 2 a.m.)."
}
verify() {
  t "ana's crontab still has the report job" bash -c 'crontab -l -u ana | grep -q report.sh'
  t "a report written by cron in the last 2 minutes holds the rows" bash -c 'f=$(find /tmp -maxdepth 1 -name "report-*.log" -user ana -mmin -2 | head -n1); [ -n "$f" ] && grep -q "rows: 42" "$f"'
  t "the log name still has the date in it" bash -c 'ls /tmp/report-"$(date +%F)".log'
}
