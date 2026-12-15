# title: Join two lists on an ID
# machine: ubuntu
setup() {
  mkdir -p /srv/text /root/answers; rm -f /root/answers/staff.txt
  python3 -c "
import random
ids=random.sample(range(100,999),25)
names=['ana','ben','cara','dan','eva','finn','gus','hana','ivo','jo','kai','lena','max','nia','omar','pia','quin','rae','sam','tia','uma','vic','wil','xan','yuri']
open('/srv/text/names.txt','w').write(''.join(f'{i} {n}\n' for i,n in zip(ids,names)))
d=random.sample(ids,18)
open('/srv/text/depts.txt','w').write(''.join(f'{i} {random.choice([\"ops\",\"dev\",\"sales\",\"finance\"])}\n' for i in d))"
}
check() {
  t "staff.txt: 'id name dept' for every ID in both files, sorted by ID" bash -c "diff -q /root/answers/staff.txt <(join <(sort -k1,1 /srv/text/names.txt) <(sort -k1,1 /srv/text/depts.txt))"
}
