# title: Answer questions from the journal
# machine: ubuntu
setup() {
  mkdir -p /root/answers; rm -f /root/answers/journal.txt
  n=$(( RANDOM % 5 + 3 )); w=$(( RANDOM % 4 + 2 ))
  for _ in $(seq $n); do echo "charge declined: gateway timeout" | systemd-cat -t payments -p err; done
  for _ in $(seq $w); do echo "retrying charge" | systemd-cat -t payments -p warning; done
  echo "payments ready" | systemd-cat -t payments -p info
  echo "$n $w" > /var/lib/lab/journal-query
}
check() {
  local n w; read -r n w < /var/lib/lab/journal-query
  t "line 1: the number of err messages from payments since setup" bash -c "[ \"\$(sed -n 1p /root/answers/journal.txt | tr -d ' ')\" = $n ]"
  t "line 2: the number of warning messages (only warning) from payments" bash -c "[ \"\$(sed -n 2p /root/answers/journal.txt | tr -d ' ')\" = $w ]"
}
