# title: Sort a server list by two keys
# machine: ubuntu
setup() {
  mkdir -p /srv/text /root/answers; rm -f /root/answers/sorted.txt
  python3 -c "
import random
names=['web','db','cache','mq','api','auth','log','mon','ci','dns']
rows=[f'{n}{i:02d} {random.choice([4,8,16,32,64,128])} {random.randint(20,2000)}' for n in names for i in range(1,4)]
random.shuffle(rows); open('/srv/text/servers.txt','w').write('\n'.join(rows)+'\n')"
}
check() {
  t "sorted.txt: RAM (column 2) biggest first; equal RAM sorted by name A-Z" bash -c "diff -q /root/answers/sorted.txt <(sort -k2,2nr -k1,1 /srv/text/servers.txt)"
}
