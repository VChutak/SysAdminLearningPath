# title: Who is trying to break in?
# machine: ubuntu
setup() {
  mkdir -p /srv/text /root/answers; rm -f /root/answers/attackers.txt
  python3 -c "
import random
L=[]
for _ in range(800):
  ip=f'{random.randint(1,223)}.{random.randint(0,255)}.{random.randint(0,255)}.{random.randint(1,254)}'
  r=random.random()
  if r<.25: L.append(f'Dec 15 10:00:01 lab sshd[{random.randint(100,9999)}]: Failed password for invalid user {random.choice([\"admin\",\"test\",\"oracle\",\"pi\"])} from {ip} port 22 ssh2')
  elif r<.4: L.append(f'Dec 15 10:00:01 lab sshd[{random.randint(100,9999)}]: Failed password for root from {ip} port 22 ssh2')
  else: L.append(f'Dec 15 10:00:01 lab sshd[{random.randint(100,9999)}]: Accepted publickey for deploy from {ip} port 22 ssh2')
open('/srv/text/auth.log','w').write('\n'.join(L)+'\n')"
}
check() {
  t "attackers.txt: the unique IPs with 'Failed password for invalid user', sorted, one per line" bash -c "diff -q /root/answers/attackers.txt <(grep 'Failed password for invalid user' /srv/text/auth.log | grep -oE '([0-9]{1,3}\\.){3}[0-9]{1,3}' | sort -u)"
}
