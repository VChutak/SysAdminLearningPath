#!/usr/bin/env bash
# r1-syslog.sh: r1's log forwarding. Its sshd and DHCP server log to files; this
# follows them and sends each new line to the collector as syslog over UDP 514,
# the way a network device sends to "logging host 10.20.99.10".
send() { logger --rfc3164 --udp -n 10.20.99.10 -P 514 -p "$1" -t "$2"; }
tail -n0 -F /var/log/sshd-r1.log 2>/dev/null | sed -u 's/\r$//' | send auth.info sshd &
# dnsmasq writes its own "Mon DD HH:MM:SS dnsmasq-dhcp[PID]: " prefix: drop it
tail -n0 -F /var/log/dnsmasq-r1.log 2>/dev/null | sed -u 's/^[A-Z][a-z]* *[0-9]* [0-9:]* [^ ]*: //' | send daemon.info dnsmasq-dhcp &
wait
