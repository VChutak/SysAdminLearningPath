# title: A central log server
# machine: ubuntu
setup() { rm -f /etc/rsyslog.d/*remote* ; rm -rf /var/log/remote; systemctl restart rsyslog; }
check() {
  local tag="lab-$RANDOM"
  t "rsyslog listens on TCP port 514" bash -c "ss -ltnH | grep -qE ':514 '"
  t "rsyslog's configuration is valid" rsyslogd -N1
  logger -n 127.0.0.1 -P 514 -T --rfc3164 -t remotetest "$tag" 2>/dev/null; sleep 2
  t "a message received over the network lands under /var/log/remote/<hostname>/" bash -c "grep -rqs '$tag' /var/log/remote/*/"
}
