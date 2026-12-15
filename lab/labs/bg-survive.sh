# title: Start a job that survives logging out
# machine: ubuntu
setup() {
  pkill -f /root/practice/longjob.sh 2>/dev/null
  mkdir -p /root/practice; rm -f /root/practice/heartbeat
  printf '#!/bin/bash\nwhile true; do date +%%s > /root/practice/heartbeat; sleep 2; done\n' > /root/practice/longjob.sh
  chmod 755 /root/practice/longjob.sh
}
check() {
  local pid sid
  pid=$(pgrep -f /root/practice/longjob.sh | head -n1)
  t "longjob.sh is running" test -n "$pid"
  t "it is still writing its heartbeat (less than 6 s old)" bash -c "[ \$(( \$(date +%s) - \$(cat /root/practice/heartbeat) )) -lt 6 ]"
  sid=$(ps -o sid= -p "${pid:-1}" | tr -d ' ')
  t "the shell you started it from is gone (you logged out, it survived)" bash -c "[ '$sid' = '$pid' ] || [ ! -d /proc/$sid ] || ! grep -qE 'bash|sh\$' /proc/$sid/comm"
  t "it ignores hangups or has no terminal (nohup, setsid or disown)" bash -c "[ \"\$(ps -o tty= -p $pid | tr -d ' ')\" = '?' ] || grep -q '^SigIgn:.*[13579bdf]\$' /proc/$pid/status"
}
