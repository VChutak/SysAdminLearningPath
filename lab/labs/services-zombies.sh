# title: Find the parent of the zombies
# machine: ubuntu
setup() {
  mkdir -p /root/answers /opt/spawner; rm -f /root/answers/zombies.txt
  cat > /opt/spawner/spawner.py <<'P'
import os, time
while True:
    if os.fork() == 0:
        os._exit(0)          # the child exits; the parent never calls wait(): a zombie
    time.sleep(3)
P
  printf '[Unit]\nDescription=Queue spawner\n\n[Service]\nExecStart=/usr/bin/python3 /opt/spawner/spawner.py\n' > /etc/systemd/system/queue-spawner.service
  systemctl daemon-reload; systemctl restart queue-spawner
}
check() {
  t "zombies.txt: unit= the systemd unit whose process leaves the zombies" bash -c "grep -qx 'unit=queue-spawner.service' /root/answers/zombies.txt || grep -qx 'unit=queue-spawner' /root/answers/zombies.txt"
  t "zombies.txt: ppid= the PID of that parent process (as it was when you looked)" bash -c "grep -qE '^ppid=[0-9]+\$' /root/answers/zombies.txt"
  t "the spawner is stopped, so no zombies are left" bash -c "! systemctl is-active -q queue-spawner && sleep 1 && [ \$(ps -eo stat= | grep -c '^Z') -eq 0 ]"
}
