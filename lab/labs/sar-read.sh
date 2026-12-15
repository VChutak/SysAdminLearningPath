# title: Read a day of sar history, and turn collection on
# machine: ubuntu
setup() {
  mkdir -p /root/answers; rm -f /root/answers/sar.txt; rm -rf /etc/tuned/web-tuned
  sed -i 's/^ENABLED=.*/ENABLED="false"/' /etc/default/sysstat
  systemctl disable -q --now sysstat sysstat-collect.timer 2>/dev/null; rm -f /var/log/sysstat/sa*
  python3 - "$LAB_STATE/sar-read" > /root/sar-cpu.txt <<'P'
import random, sys
busy, io = random.sample(range(7, 22), 2)
print("Linux 6.8.0-49-generic (web-01) \t12/14/2026 \t_x86_64_\t(4 CPU)\n")
print("00:00:01        CPU     %user     %nice   %system   %iowait    %steal     %idle")
rows = []
for h in range(24):
    for m in (10, 20, 30, 40, 50, 0):
        hh = h if m else (h + 1) % 24
        if hh == 0 and m == 0: continue
        u = random.uniform(55, 75) if h == busy else random.uniform(3, 25)
        s = random.uniform(10, 18) if h == busy else random.uniform(1, 6)
        w = random.uniform(25, 40) if h == io else random.uniform(0, 3)
        idle = max(0.0, 100 - u - s - w - 0.1)
        rows.append((u, s, w, idle))
        print(f"{hh:02d}:{m:02d}:01        all {u:9.2f} {0.10:9.2f} {s:9.2f} {w:9.2f} {0.00:9.2f} {idle:9.2f}")
avg = [sum(r[i] for r in rows) / len(rows) for i in range(4)]
print(f"Average:        all {avg[0]:9.2f} {0.10:9.2f} {avg[1]:9.2f} {avg[2]:9.2f} {0.00:9.2f} {avg[3]:9.2f}")
open(sys.argv[1], "w").write(f"{busy:02d}\n{io:02d}\n{avg[3]:.2f}\n")
P
  echo "Yesterday's sar -u output is in /root/sar-cpu.txt"
}
check() {
  local f=/root/answers/sar.txt s="$LAB_STATE/sar-read" p=/etc/tuned/web-tuned/tuned.conf
  t "line 1: the hour (HH) with the most CPU use (%user + %system)" bash -c "[ \"\$(printf '%02d' \$((10#\$(sed -n 1p $f | tr -dc 0-9))))\" = \"\$(sed -n 1p $s)\" ]"
  t "line 2: the hour (HH) with the highest %iowait" bash -c "[ \"\$(printf '%02d' \$((10#\$(sed -n 2p $f | tr -dc 0-9))))\" = \"\$(sed -n 2p $s)\" ]"
  t "line 3: the day's average %idle, as printed" bash -c "[ \"\$(sed -n 3p $f | tr -d ' ')\" = \"\$(sed -n 3p $s)\" ]"
  t "sysstat collection is enabled in /etc/default/sysstat" bash -c "grep -qx 'ENABLED=\"true\"' /etc/default/sysstat"
  t "the collection timer is enabled and active" bash -c "systemctl is-enabled -q sysstat-collect.timer && systemctl is-active -q sysstat-collect.timer"
  t "today's data file exists and sar -u reads it" bash -c "[ -s /var/log/sysstat/sa\$(date +%d) ] && sar -u >/dev/null"
  t "tuned profile web-tuned includes throughput-performance" bash -c "python3 -c \"import configparser as c; p=c.ConfigParser(); p.read('$p'); exit(0 if p.get('main','include')=='throughput-performance' else 1)\""
  t "and sets net.core.somaxconn=4096 in its [sysctl] section" bash -c "python3 -c \"import configparser as c; p=c.ConfigParser(); p.read('$p'); exit(0 if p.get('sysctl','net.core.somaxconn').strip()=='4096' else 1)\""
}
