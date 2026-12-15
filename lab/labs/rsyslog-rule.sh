# title: Send one application's messages to their own file
# machine: ubuntu
setup() { rm -f /etc/rsyslog.d/*myapp* /var/log/myapp.log; systemctl restart rsyslog; }
check() {
  local tag="lab-$RANDOM"
  logger -p local3.warning "$tag"; sleep 1
  t "rsyslog's configuration is valid (rsyslogd -N1)" rsyslogd -N1
  t "local3 messages land in /var/log/myapp.log" grep -q "$tag" /var/log/myapp.log
  t "and not in the general syslog" bash -c "! grep -q '$tag' /var/log/syslog /var/log/messages 2>/dev/null"
  t "the rule is a file in /etc/rsyslog.d/" bash -c "grep -ls 'local3' /etc/rsyslog.d/*.conf"
}
