# title: Everything about one process
# machine: ubuntu
setup() {
  id svc >/dev/null 2>&1 || useradd -r -s /usr/sbin/nologin svc
  pkill -f 'queue-worker --queue' 2>/dev/null; sleep 0.5
  local q d lock
  q=q$((RANDOM % 900 + 100)); d=/srv/jobs/$q; lock=/var/tmp/worker-$RANDOM.lock
  mkdir -p "$d" && chown svc "$d"; : > "$lock"; chown svc "$lock"
  echo "$q $d $lock" > "$LAB_STATE/ps.answer"
  cat > /usr/local/bin/queue-worker <<'P'
#!/usr/bin/python3
import sys, time
f = open(sys.argv[3], "a")
while True:
    time.sleep(5)
P
  chmod 755 /usr/local/bin/queue-worker
  (cd "$d" && setsid setpriv --reuid=svc --regid=svc --init-groups /usr/local/bin/queue-worker --queue "$q" "$lock" >/dev/null 2>&1 &)
  mkdir -p /root/answers; rm -f /root/answers/process.txt
}
check() {
  local q d lock pid; read -r q d lock < "$LAB_STATE/ps.answer"
  pid=$(pgrep -u svc -f "queue-worker --queue $q" | head -n1)
  local f=/root/answers/process.txt
  t "pid= the PID of the queue-worker process" bash -c "grep -qx 'pid=$pid' $f"
  t "user= the user it runs as" bash -c "grep -qx 'user=svc' $f"
  t "cwd= its current working directory" bash -c "grep -qx 'cwd=$d' $f"
  t "lock= the full path of the .lock file it holds open" bash -c "grep -qx 'lock=$lock' $f"
}
