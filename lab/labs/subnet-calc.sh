# title: Work out a subnet by hand
# machine: ubuntu
setup() {
  mkdir -p /root/answers; rm -f /root/answers/subnet.txt
  local p=$(( RANDOM % 7 + 22 )) a=$(( RANDOM % 200 + 10 )) b=$(( RANDOM % 250 )) c=$(( RANDOM % 254 + 1 ))
  echo "172.$(( a % 16 + 16 )).$b.$c/$p" > "$LAB_STATE/subnet-calc"
  echo "Your address: $(cat "$LAB_STATE/subnet-calc")   (also in $LAB_STATE/subnet-calc)"
}
check() {
  local net; net=$(cat "$LAB_STATE/subnet-calc")
  local want; want=$(python3 -c "import ipaddress as i; n=i.ip_interface('$net').network; h=list(n.hosts()); print(n.network_address, n.broadcast_address, h[0], h[-1], len(h), sep='\n')")
  local k=0 what
  for what in "network address" "broadcast address" "first usable host" "last usable host" "number of usable hosts"; do
    k=$((k+1)); t "line $k: $what" bash -c "[ \"\$(sed -n ${k}p /root/answers/subnet.txt | tr -d ' ')\" = '$(sed -n ${k}p <<<"$want")' ]"
  done
}
