# title: Read the routing table
# machine: ubuntu
setup() { mkdir -p /root/answers; rm -f /root/answers/route.txt; }
check() {
  local gw dev src; read -r gw dev src < <(ip route get 1.1.1.1 | awk '{for(i=1;i<=NF;i++){if($i=="via")g=$(i+1);if($i=="dev")d=$(i+1);if($i=="src")s=$(i+1)}} END{print g,d,s}')
  t "line 1: the default gateway" bash -c "[ \"\$(sed -n 1p /root/answers/route.txt)\" = '$gw' ]"
  t "line 2: the interface traffic to 1.1.1.1 leaves through" bash -c "[ \"\$(sed -n 2p /root/answers/route.txt)\" = '$dev' ]"
  t "line 3: the source address it uses" bash -c "[ \"\$(sed -n 3p /root/answers/route.txt)\" = '$src' ]"
}
