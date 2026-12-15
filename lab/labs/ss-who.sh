# title: Who is connected to what?
# machine: ubuntu
setup() {
  mkdir -p /root/answers /opt/lab-ss; rm -f /root/answers/sockets.txt
  local p=$((RANDOM % 900 + 6100)) u=$((RANDOM % 900 + 5100)) n=$((RANDOM % 4 + 3))
  echo "$p $u $n" > "$LAB_STATE/ss-who"
  cat > /opt/lab-ss/queue.py <<'P'
import socket, sys, threading
s = socket.socket(); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
s.bind(("127.0.0.1", int(sys.argv[1]))); s.listen()
def hold(c):
    while c.recv(1024): pass
while True:
    c, _ = s.accept(); threading.Thread(target=hold, args=(c,), daemon=True).start()
P
  cat > /opt/lab-ss/agent.py <<'P'
import socket, sys, time
port, n = int(sys.argv[1]), int(sys.argv[2])
time.sleep(1)
conns = [socket.create_connection(("127.0.0.1", port)) for _ in range(n)]
while True: time.sleep(60)
P
  cat > /opt/lab-ss/beacon.py <<'P'
import socket, sys
s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.bind(("0.0.0.0", int(sys.argv[1])))
while True: s.recvfrom(1024)
P
  unit() { printf '[Unit]\nDescription=%s\n\n[Service]\nExecStart=/usr/bin/python3 /opt/lab-ss/%s\n\n[Install]\nWantedBy=multi-user.target\n' "$1" "$2" > "/usr/lib/systemd/system/$1.service"; }
  unit job-queue "queue.py $p"
  unit sync-agent "agent.py $p $n"
  unit beacon "beacon.py $u"
  systemctl daemon-reload
  for s in job-queue sync-agent beacon; do systemctl enable -q "$s"; systemctl restart "$s"; done
}
check() {
  local f=/root/answers/sockets.txt p u n; read -r p u n < "$LAB_STATE/ss-who"
  t "line 1: the TCP port job-queue listens on" bash -c "[ \"\$(sed -n 1p $f | tr -d ' ')\" = $p ]"
  t "line 2: the PID of the process listening on that port" bash -c "[ \"\$(sed -n 2p $f | tr -d ' ')\" = \"\$(systemctl show -P MainPID job-queue)\" ]"
  t "line 3: how many established connections sync-agent has open to it" bash -c "[ \"\$(sed -n 3p $f | tr -d ' ')\" = \"\$(ss -Htn state established \"dport = :$p\" | wc -l)\" ]"
  t "line 4: the UDP port beacon listens on" bash -c "[ \"\$(sed -n 4p $f | tr -d ' ')\" = $u ]"
}
