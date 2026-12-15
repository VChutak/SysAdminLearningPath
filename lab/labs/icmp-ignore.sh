# title: Make a host ignore ping
# machine: ubuntu
setup() {
  grep -ls 'icmp_echo_ignore_all' /etc/sysctl.d/*.conf /etc/sysctl.conf 2>/dev/null | grep -v '^/etc/sysctl.conf$' | xargs -r rm -f
  sed -i '/icmp_echo_ignore_all/d' /etc/sysctl.conf 2>/dev/null
  sysctl -qw net.ipv4.icmp_echo_ignore_all=0
  mkdir -p /root/answers; rm -f /root/answers/icmp.txt
}
check() {
  t "the kernel ignores echo requests now (net.ipv4.icmp_echo_ignore_all = 1)" bash -c "[ \$(sysctl -n net.ipv4.icmp_echo_ignore_all) = 1 ]"
  t "even ping 127.0.0.1 gets no reply" bash -c "! ping -c 1 -W 1 127.0.0.1"
  t "the setting is in a file in /etc/sysctl.d/, so it survives a reboot" bash -c "grep -hsE '^\s*net\.ipv4\.icmp_echo_ignore_all\s*=\s*1\s*\$' /etc/sysctl.d/*.conf | grep -q ."
  t "line 1: the ICMP type number of an echo request" bash -c "[ \"\$(sed -n 1p /root/answers/icmp.txt | tr -d ' ')\" = 8 ]"
  t "line 2: the ICMP type number of an echo reply" bash -c "[ \"\$(sed -n 2p /root/answers/icmp.txt | tr -d ' ')\" = 0 ]"
  t "line 3: the ICMP type number traceroute relies on (time exceeded)" bash -c "[ \"\$(sed -n 3p /root/answers/icmp.txt | tr -d ' ')\" = 11 ]"
}
