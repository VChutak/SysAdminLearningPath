# title: Reload a config without a restart
# machine: ubuntu
setup() {
  mkdir -p /opt/configd
  echo "level=info" > /etc/configd.conf
  cat > /opt/configd/configd.py <<'P'
import signal, time
def load(*_):
    open("/run/configd.state", "w").write(open("/etc/configd.conf").read())
signal.signal(signal.SIGHUP, load)
load()
while True:
    time.sleep(1)
P
  printf '[Unit]\nDescription=Config daemon\n\n[Service]\nExecStart=/usr/bin/python3 /opt/configd/configd.py\n' > /usr/lib/systemd/system/configd.service
  systemctl daemon-reload; systemctl restart configd; sleep 1
  systemctl show configd -p MainPID --value > "$LAB_STATE/configd.pid"
}
check() {
  t "/etc/configd.conf says level=debug" grep -qx 'level=debug' /etc/configd.conf
  t "the running daemon picked it up" bash -c "grep -qx 'level=debug' /run/configd.state"
  t "without a restart (same PID as after setup)" bash -c "[ \"\$(systemctl show configd -p MainPID --value)\" = \"\$(cat $LAB_STATE/configd.pid)\" ]"
}
