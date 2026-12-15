# title: Find what a program is missing with strace
# machine: ubuntu
setup() {
  mkdir -p /root/answers; rm -f /root/answers/strace.txt
  local old; old=$(cat "$LAB_STATE/strace-missing" 2>/dev/null | head -1); [ -n "$old" ] && rm -rf "$(dirname "$old")"
  local dir port=$((RANDOM % 900 + 7100))
  dir="/var/lib/inv-$(tr -dc a-z0-9 </dev/urandom | head -c 6)"
  printf '%s/token\n%s\n' "$dir" "$port" > "$LAB_STATE/strace-missing"
  local enc; enc=$(printf '%s|%s' "$dir/token" "$port" | base64 -w0)
  cat > /usr/local/bin/invoice-sync <<P
#!/usr/bin/python3 -IS
import base64, socket, sys
p, port = base64.b64decode("$enc").decode().split("|")
try: open(p).read()
except OSError: sys.exit("invoice-sync: startup failed (code 3)")
try: socket.create_connection(("127.0.0.1", int(port))).close()
except OSError: sys.exit("invoice-sync: startup failed (code 4)")
print("invoice-sync: ok")
P
  chmod 755 /usr/local/bin/invoice-sync
  echo "Run invoice-sync. Its error message tells you nothing; find out why it fails."
}
check() {
  local f=/root/answers/strace.txt path port; path=$(sed -n 1p "$LAB_STATE/strace-missing"); port=$(sed -n 2p "$LAB_STATE/strace-missing")
  t "line 1: the full path of the file invoice-sync cannot open" bash -c "[ \"\$(sed -n 1p $f | tr -d ' ')\" = '$path' ]"
  t "that file now exists, so invoice-sync gets past it (code 3 is gone)" bash -c "! invoice-sync 2>&1 | grep -q 'code 3'"
  t "line 2: the TCP port it then tries to connect to" bash -c "[ \"\$(sed -n 2p $f | tr -d ' ')\" = $port ]"
}
