# title: Search rotated, compressed logs
# machine: ubuntu
setup() {
  rm -rf /var/log/shop; mkdir -p /var/log/shop
  local i n
  for i in 0 1 2 3 4 5; do
    f=/var/log/shop/app.log; [ $i -gt 0 ] && f=/var/log/shop/app.log.$i
    for n in $(seq 1 400); do
      case $((RANDOM % 9)) in 0) echo "2026-12-0$((i+1)) ERROR payment timeout id=$n";; 1) echo "2026-12-0$((i+1)) WARN slow query";; *) echo "2026-12-0$((i+1)) INFO ok";; esac
    done > "$f"
    [ $i -gt 1 ] && gzip "$f"
  done
  zcat -f /var/log/shop/app.log* | grep -c 'ERROR payment timeout' > "$LAB_STATE/zgrep.count"
}
check() {
  t "/root/answers/errors.txt holds the number of 'ERROR payment timeout' lines in all shop logs, plain and .gz" bash -c "[ \"\$(tr -dc 0-9 < /root/answers/errors.txt)\" = \"\$(cat $LAB_STATE/zgrep.count)\" ]"
  t "the logs were not unpacked (the .gz files are still there)" bash -c "ls /var/log/shop/app.log.5.gz"
}
