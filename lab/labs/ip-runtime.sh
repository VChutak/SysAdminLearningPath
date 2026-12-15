# title: Give an interface an address and a route
# machine: ubuntu
setup() { ip link del lab0 2>/dev/null; ip link add lab0 type veth peer name lab1; ip link set lab1 up; }
check() {
  t "lab0 is up" bash -c "ip -br link show lab0 | grep -qw UP"
  t "lab0 has 192.168.77.10/24" bash -c "ip -br addr show lab0 | grep -q '192.168.77.10/24'"
  t "10.99.0.0/16 is routed via 192.168.77.1 on lab0" bash -c "ip route show 10.99.0.0/16 | grep -q 'via 192.168.77.1 dev lab0'"
  t "ip route get 10.99.5.5 picks that route" bash -c "ip route get 10.99.5.5 | grep -q 'via 192.168.77.1'"
}
