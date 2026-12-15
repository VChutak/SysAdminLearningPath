# title: Probe a host's ports and path MTU
# machine: ubuntu
setup() {
  mkdir -p /root/answers; rm -f /root/answers/probe.txt
  systemctl stop 'lab-remote-*' 2>/dev/null; ip netns del remote 2>/dev/null; ip netns del mid 2>/dev/null; ip link del rveth0 2>/dev/null
  local mtus=(1280 1400 1420 1450 1480) mtu ports p
  mtu=${mtus[$((RANDOM % 5))]}
  ports=$(shuf -i 8000-8100 -n 3 | sort -n | xargs)
  echo "$mtu" > "$LAB_STATE/port-probe"; echo "$ports" >> "$LAB_STATE/port-probe"
  # this machine (10.50.1.1) -> router "mid" -> a link with a smaller MTU -> the host 10.50.0.2
  ip netns add mid; ip netns add remote
  ip link add rveth0 type veth peer name m0 netns mid
  ip link add m1 netns mid type veth peer name r0 netns remote
  ip addr add 10.50.1.1/24 dev rveth0; ip link set rveth0 up
  ip -n mid addr add 10.50.1.254/24 dev m0; ip -n mid link set m0 up
  ip -n mid addr add 10.50.0.1/24 dev m1; ip -n mid link set m1 mtu "$mtu" up
  ip netns exec mid sysctl -qw net.ipv4.ip_forward=1
  ip -n remote addr add 10.50.0.2/24 dev r0; ip -n remote link set r0 mtu "$mtu" up; ip -n remote link set lo up
  ip -n remote route add default via 10.50.0.1
  ip route replace 10.50.0.0/24 via 10.50.1.254; ip route flush cache
  for p in $ports; do
    systemd-run -q --unit "lab-remote-$p" ip netns exec remote python3 -m http.server "$p" --bind 10.50.0.2 --directory /tmp
  done
  echo "A host is at 10.50.0.2. Investigate it from here."
}
check() {
  local f=/root/answers/probe.txt mtu ports; mtu=$(sed -n 1p "$LAB_STATE/port-probe"); ports=$(sed -n 2p "$LAB_STATE/port-probe")
  t "line 1: the TCP ports open on 10.50.0.2 between 8000 and 8100, lowest first, separated by spaces" bash -c "[ \"\$(sed -n 1p $f | tr ',' ' ' | xargs)\" = '$ports' ]"
  t "line 2: the path MTU to 10.50.0.2" bash -c "[ \"\$(sed -n 2p $f | tr -d ' ')\" = $mtu ]"
  t "line 3: the largest ping payload (ping -M do -s N) that gets through" bash -c "[ \"\$(sed -n 3p $f | tr -d ' ')\" = $((mtu - 28)) ]"
}
