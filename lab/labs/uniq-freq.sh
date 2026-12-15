# title: A frequency table of status codes
# machine: ubuntu
setup() {
  mkdir -p /srv/text /root/answers; rm -f /root/answers/codes.txt
  python3 -c "
import random
codes=random.choices(['200','301','304','404','500','502','403'],[60,6,8,10,3,2,4],k=2000)
with open('/srv/text/web.log','w') as f:
  for c in codes: f.write(f'10.1.{random.randint(0,3)}.{random.randint(1,99)} - - [15/Dec/2026] \"GET /x HTTP/1.1\" {c} {random.randint(100,9000)}\n')"
}
check() {
  local exp=/tmp/codes.expected
  awk '{print $6}' /srv/text/web.log | sort | uniq -c | awk '{print $1, $2}' | sort > "$exp"
  t "codes.txt has every status code with its count ('count code')" bash -c "diff -q <(awk '{print \$1, \$2}' /root/answers/codes.txt | sort) $exp"
  t "most frequent first (counts never go up)" bash -c "awk '{print \$1}' /root/answers/codes.txt | sort -c -nr"
}
