# title: Shorten IPv6 addresses correctly
# machine: ubuntu
setup() {
  mkdir -p /root/answers; rm -f /root/answers/ipv6.txt
  python3 - > "$LAB_STATE/ipv6-compress" <<'P'
import random, ipaddress as i
for _ in range(3):
    g=[random.choice([0,0,0,random.randint(1,0xffff),random.randint(1,0xfff)]) for _ in range(8)]
    g[0]=0x2001; g[1]=0xdb8
    print(i.IPv6Address(":".join(f"{x:04x}" for x in g)).exploded)
P
  echo "Shorten these (one per line, same order):"; cat "$LAB_STATE/ipv6-compress"
}
check() {
  local k=0 a
  while read -r a; do k=$((k+1))
    t "line $k: $a in its shortest form" bash -c "[ \"\$(sed -n ${k}p /root/answers/ipv6.txt | tr -d ' ')\" = '$(python3 -c "import ipaddress as i; print(i.IPv6Address('$a').compressed)")' ]"
  done < "$LAB_STATE/ipv6-compress"
}
