# title: Read ping output
# machine: ubuntu
setup() {
  mkdir -p /root/answers; rm -f /root/answers/ping.txt
  python3 - "$LAB_STATE/ping-read" > /root/ping.txt <<'P'
import random, statistics, sys
n = 20
lost = sorted(random.sample(range(1, n + 1), random.randint(1, 5)))
base = random.uniform(8, 40); jit = random.choice([0.3, 0.8, 6, 15])
print(f"PING api.example.net (198.51.100.23) 56(84) bytes of data.")
rtts = []
for s in range(1, n + 1):
    if s in lost: continue
    r = round(max(1.0, random.gauss(base, jit)), 1); rtts.append(r)
    print(f"64 bytes from 198.51.100.23: icmp_seq={s} ttl=54 time={r} ms")
print()
print("--- api.example.net ping statistics ---")
loss = round(100 * len(lost) / n)
print(f"{n} packets transmitted, {len(rtts)} received, {loss}% packet loss, time {n*1000-1}ms")
avg = sum(rtts) / len(rtts)
mdev = (sum(r * r for r in rtts) / len(rtts) - avg * avg) ** 0.5
print(f"rtt min/avg/max/mdev = {min(rtts):.3f}/{avg:.3f}/{max(rtts):.3f}/{mdev:.3f} ms")
open(sys.argv[1], "w").write(f"{loss}\n{avg:.3f}\n{' '.join(map(str, lost))}\n")
P
  echo "The output of a ping to a slow API is in /root/ping.txt"
}
check() {
  local f=/root/answers/ping.txt s="$LAB_STATE/ping-read"
  t "line 1: the packet loss, as a number (no % sign)" bash -c "[ \"\$(sed -n 1p $f | tr -d ' %')\" = \"\$(sed -n 1p $s)\" ]"
  t "line 2: the average round-trip time in ms, as printed" bash -c "[ \"\$(sed -n 2p $f | tr -d ' ' | sed 's/ms\$//')\" = \"\$(sed -n 2p $s)\" ]"
  t "line 3: the icmp_seq numbers that got no reply, separated by spaces" bash -c "[ \"\$(sed -n 3p $f | tr ',' ' ' | xargs)\" = \"\$(sed -n 3p $s)\" ]"
}
