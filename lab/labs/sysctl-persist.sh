# title: Tune the kernel, permanently
# machine: ubuntu
setup() { rm -f /etc/sysctl.d/90-lab.conf; sysctl -qw net.ipv4.ip_forward=0 net.core.somaxconn=4096 net.ipv4.tcp_syncookies=1 2>/dev/null; sysctl -qw net.core.somaxconn=128; true; }
check() {
  t "IP forwarding is on now" bash -c "[ \$(sysctl -n net.ipv4.ip_forward) = 1 ]"
  t "net.core.somaxconn is 4096 now" bash -c "[ \$(sysctl -n net.core.somaxconn) = 4096 ]"
  t "both are set in /etc/sysctl.d/90-lab.conf" bash -c "grep -qE '^net.ipv4.ip_forward *= *1' /etc/sysctl.d/90-lab.conf && grep -qE '^net.core.somaxconn *= *4096' /etc/sysctl.d/90-lab.conf"
  t "they survive a reset and a reload from the files" bash -c "sysctl -qw net.ipv4.ip_forward=0 net.core.somaxconn=128 && sysctl -q -p <(grep -hsE '^\\s*(net\\.ipv4\\.ip_forward|net\\.core\\.somaxconn)\\s*=' /etc/sysctl.conf /etc/sysctl.d/*.conf) >/dev/null && [ \$(sysctl -n net.ipv4.ip_forward) = 1 ] && [ \$(sysctl -n net.core.somaxconn) = 4096 ]"
}
