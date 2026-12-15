# title: Glue columns into a CSV
# machine: ubuntu
setup() {
  mkdir -p /srv/text /root/answers; rm -f /root/answers/inventory.csv /root/answers/hostline.txt
  python3 -c "
import random
n=random.randint(6,12)
h=[f'srv{i:02d}' for i in range(1,n+1)]
open('/srv/text/hosts.col','w').write('\n'.join(h)+'\n')
open('/srv/text/ips.col','w').write('\n'.join(f'10.9.0.{i}' for i in range(1,n+1))+'\n')
open('/srv/text/roles.col','w').write('\n'.join(random.choice(['web','db','cache']) for _ in h)+'\n')"
}
check() {
  t "inventory.csv: host,ip,role on each line" bash -c "diff -q /root/answers/inventory.csv <(paste -d, /srv/text/hosts.col /srv/text/ips.col /srv/text/roles.col)"
  t "hostline.txt: all host names on one line, separated by spaces" bash -c "diff -q /root/answers/hostline.txt <(paste -sd' ' /srv/text/hosts.col)"
}
