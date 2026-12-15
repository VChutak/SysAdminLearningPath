# title: Read top: memory, threads and nice
# machine: ubuntu
setup() {
  mkdir -p /root/answers /opt/lab-top; rm -f /root/answers/top.txt
  local mb=$((RANDOM % 150 + 150)) th=$((RANDOM % 8 + 5)) ni=$((RANDOM % 15 + 5))
  echo "$th $ni" > "$LAB_STATE/top-read"
  cat > /opt/lab-top/hold.py <<'P'
import sys, threading, time
mb, threads = int(sys.argv[1]), int(sys.argv[2])
buf = bytearray(mb * 1024 * 1024)
for i in range(0, len(buf), 4096): buf[i] = 1
for _ in range(threads - 1): threading.Thread(target=lambda: time.sleep(10**9), daemon=True).start()
while True: time.sleep(60)
P
  unit() { printf '[Unit]\nDescription=%s\n\n[Service]\nExecStart=/usr/bin/python3 /opt/lab-top/hold.py %s\nNice=%s\n\n[Install]\nWantedBy=multi-user.target\n' "$1" "$2" "$3" > "/usr/lib/systemd/system/$1.service"; }
  unit cache-loader "$mb 1" 0
  unit ingest-worker "20 $th" 0
  unit batch-export "30 1" "$ni"
  systemctl daemon-reload
  for s in cache-loader ingest-worker batch-export; do systemctl enable -q "$s"; systemctl restart "$s"; done
}
check() {
  local f=/root/answers/top.txt th ni; read -r th ni < "$LAB_STATE/top-read"
  local big; big=$(ps -eo pid=,rss= --sort=-rss | awk 'NR==1{print $1}')
  t "line 1: the PID of the process using the most resident memory (RES)" bash -c "[ \"\$(sed -n 1p $f | tr -d ' ')\" = $big ]"
  t "line 2: how many threads ingest-worker's process runs" bash -c "[ \"\$(sed -n 2p $f | tr -d ' ')\" = $th ]"
  t "line 3: the nice value batch-export runs at" bash -c "[ \"\$(sed -n 3p $f | tr -d ' ')\" = $ni ]"
}
