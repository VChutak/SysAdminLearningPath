# title: Cut a range of lines out of a log
# machine: ubuntu
setup() {
  mkdir -p /srv/text /root/answers; rm -f /root/answers/window.txt
  local s=$((RANDOM % 400 + 100))
  echo "$s" > "$LAB_STATE/range.start"
  seq 1 2000 | sed 's/^/event /' > /srv/text/events.log
  echo "Lines $s to $((s + 24)) of /srv/text/events.log" > /root/practice-range.txt
}
check() {
  local s; s=$(cat "$LAB_STATE/range.start")
  t "window.txt holds exactly the lines named in /root/practice-range.txt" bash -c "diff -q /root/answers/window.txt <(sed -n '${s},$((s + 24))p' /srv/text/events.log)"
}
