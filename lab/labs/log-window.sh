# title: Pull the right lines out of a big log
# machine: ubuntu
setup() {
  mkdir -p /root/answers /var/log/shop; rm -f /root/answers/window.txt
  python3 - > /var/log/shop/app.log <<'P'
import random, datetime as d, collections
while True:  # regenerate until one user clearly has the most ERROR lines
    t=d.datetime(2026,12,1,9,0,0); lines=[]; errs=collections.Counter()
    for _ in range(6000):
        t+=d.timedelta(seconds=random.randint(1,4))
        lvl=random.choices(["INFO","WARN","ERROR"],[85,10,5])[0]
        user=random.choice(["anna","bob","chen","dana","eli"])
        if lvl=="ERROR": errs[user]+=1
        lines.append(f"{t:%Y-%m-%d %H:%M:%S} {lvl} user={user} action={random.choice(['login','pay','cart','logout'])}")
    top=errs.most_common(2)
    if top[0][1] > top[1][1]: break
print("\n".join(lines))
P
}
check() {
  local a b c
  a=$(awk '$2>="10:00:00" && $2<"10:30:00" && $3=="ERROR"' /var/log/shop/app.log | wc -l)
  b=$(awk '$3=="ERROR"{print $4}' /var/log/shop/app.log | sort | uniq -c | sort -rn | awk 'NR==1{sub("user=","",$2); print $2}')
  c=$(tail -1 /var/log/shop/app.log | cut -d' ' -f1,2)
  t "line 1: ERROR lines from 10:00:00 up to (not including) 10:30:00" bash -c "[ \"\$(sed -n 1p /root/answers/window.txt)\" = '$a' ]"
  t "line 2: the user with the most ERROR lines (name only)" bash -c "[ \"\$(sed -n 2p /root/answers/window.txt)\" = '$b' ]"
  t "line 3: the date and time of the last line" bash -c "[ \"\$(sed -n 3p /root/answers/window.txt)\" = '$c' ]"
}
