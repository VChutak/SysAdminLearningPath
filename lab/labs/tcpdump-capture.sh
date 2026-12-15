# title: Capture a TCP handshake
# machine: ubuntu
setup() {
  mkdir -p /root/answers /srv/lab-web; echo 'captured' > /srv/lab-web/index.html
  rm -f /root/answers/web.pcap /root/answers/flags.txt
  printf '[Unit]\nDescription=lab web\n\n[Service]\nExecStart=/usr/bin/python3 -m http.server 8086 --bind 127.0.0.1 --directory /srv/lab-web\n\n[Install]\nWantedBy=multi-user.target\n' > /usr/lib/systemd/system/lab-web.service
  systemctl daemon-reload; systemctl enable -q lab-web; systemctl restart lab-web
}
check() {
  local c=/root/answers/web.pcap f=/root/answers/flags.txt
  t "/root/answers/web.pcap is a capture tcpdump can read" bash -c "tcpdump -nn -r $c 2>/dev/null | grep -q ."
  t "it holds a SYN to port 8086" bash -c "tcpdump -nn -r $c 'tcp[tcpflags] == tcp-syn and dst port 8086' 2>/dev/null | grep -q ."
  t "and the SYN-ACK that answers it" bash -c "tcpdump -nn -r $c 'tcp[tcpflags] & (tcp-syn|tcp-ack) == (tcp-syn|tcp-ack) and src port 8086' 2>/dev/null | grep -q ."
  t "and the HTTP request itself (a GET)" bash -c "tcpdump -nn -A -r $c 2>/dev/null | grep -q 'GET / HTTP'"
  t "it holds nothing but port 8086 (you used a filter)" bash -c "! tcpdump -nn -r $c 'not port 8086' 2>/dev/null | grep -q ."
  t "line 1 of flags.txt: the flags tcpdump shows on the server's answer to a SYN" bash -c "[ \"\$(sed -n 1p $f | tr -d ' []')\" = S. ]"
  t "line 2: the flags a closed port answers a SYN with" bash -c "[ \"\$(sed -n 2p $f | tr -d ' []')\" = R. ]"
}
