# title: Total bytes per client with awk
# machine: ubuntu
setup() {
  mkdir -p /srv/text /root/answers; rm -f /root/answers/bytes.txt
  python3 -c "
import random
ips=[f'10.2.{random.randint(0,9)}.{random.randint(1,254)}' for _ in range(30)]
with open('/srv/text/web.log','w') as f:
  for _ in range(3000): f.write(f'{random.choice(ips)} - - [15/Dec/2026] \"GET /x HTTP/1.1\" 200 {random.randint(100,90000)}\n')"
}
check() {
  t "bytes.txt: the 5 clients with the most bytes (last field), 'IP total', biggest first" bash -c "diff -q <(awk '{print \$1, \$2}' /root/answers/bytes.txt) <(awk '{b[\$1]+=\$NF} END{for(i in b) print i, b[i]}' /srv/text/web.log | sort -k2,2nr | head -n5)"
}
