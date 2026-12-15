# title: Read a traceroute
# machine: ubuntu
setup() {
  mkdir -p /root/answers; rm -f /root/answers/trace.txt
  python3 - "$LAB_STATE/trace-read" > /root/trace.txt <<'P'
import random, sys
hops = random.randint(9, 13)
jump = random.randint(4, hops - 3)          # first hop behind the slow link
silent = random.choice([h for h in range(2, hops) if h not in (jump - 1, jump)])
print(f"traceroute to shop.example.org (203.0.113.50), 30 hops max, 60 byte packets")
lat = random.uniform(0.4, 1.5)
for h in range(1, hops + 1):
    if h == 1: lat = random.uniform(0.3, 1.2)
    elif h == jump: lat += random.uniform(70, 140)
    else: lat += random.uniform(0.5, 4)
    if h == silent:
        print(f"{h:2d}  * * *"); continue
    ip = "203.0.113.50" if h == hops else f"10.{h}.{random.randint(0,255)}.{random.randint(1,254)}" if h < 3 else f"198.51.100.{random.randint(1,254)}"
    name = "shop.example.org" if h == hops else ip
    t = "  ".join(f"{lat + random.uniform(-0.3, 0.9):.3f} ms" for _ in range(3))
    print(f"{h:2d}  {name} ({ip})  {t}")
open(sys.argv[1], "w").write(f"{hops}\n{jump}\n{silent}\n")
P
  echo "A traceroute to a slow shop is in /root/trace.txt"
}
check() {
  local f=/root/answers/trace.txt s="$LAB_STATE/trace-read"
  t "line 1: how many hops away the destination is" bash -c "[ \"\$(sed -n 1p $f | tr -d ' ')\" = \"\$(sed -n 1p $s)\" ]"
  t "line 2: the first hop that is behind the slow link (latency jumps there and stays high)" bash -c "[ \"\$(sed -n 2p $f | tr -d ' ')\" = \"\$(sed -n 2p $s)\" ]"
  t "line 3: is the hop that shows * * * losing your traffic? yes or no" bash -c "[ \"\$(sed -n 3p $f | tr -d ' ' | tr A-Z a-z)\" = no ]"
}
