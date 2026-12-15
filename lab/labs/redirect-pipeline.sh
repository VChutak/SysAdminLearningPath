# title: Top talkers from an access log
# machine: ubuntu
setup() {
  mkdir -p /root/practice; rm -f /root/practice/top3.txt
  python3 - <<'P'
import random
random.seed()
ips = [f"10.0.{random.randint(0,9)}.{random.randint(1,254)}" for _ in range(25)]
w = [random.randint(1, 60) for _ in ips]
with open("/root/practice/access.log", "w") as f:
    for _ in range(3000):
        ip = random.choices(ips, w)[0]
        f.write(f'{ip} - - [15/Dec/2026:10:00:00 +0000] "GET / HTTP/1.1" 200 512 "-" "curl/8"\n')
P
}
check() {
  local exp; exp=$(awk '{print $1}' /root/practice/access.log | sort | uniq -c | sort -k1,1nr -k2 | head -n3 | awk '{print $1, $2}')
  t "top3.txt has 3 lines: count then IP, busiest first" bash -c "[ \"\$(awk '{print \$1, \$2}' /root/practice/top3.txt)\" = \"$exp\" ]"
}
