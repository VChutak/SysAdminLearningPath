# title: Fix a file in Vim
# machine: ubuntu
setup() {
  mkdir -p /root/practice
  cat > /root/practice/motd.txt <<'T'
Welcom to the lab servr.
Mantenance window: Sunday 02:00-04:00 UTC.
Contact: ops-team@example.com
THIS LINE MUST GO
T
}
check() {
  local f=/root/practice/motd.txt
  t "line 1 reads: Welcome to the lab server." bash -c "sed -n 1p $f | grep -qx 'Welcome to the lab server.'"
  t "line 2 reads: Maintenance window: Sunday 02:00-04:00 UTC." bash -c "sed -n 2p $f | grep -qx 'Maintenance window: Sunday 02:00-04:00 UTC.'"
  t "the line THIS LINE MUST GO is deleted" bash -c "! grep -q 'MUST GO' $f"
  t "a new last line reads: Be kind to the servers." bash -c "tail -n1 $f | grep -qx 'Be kind to the servers.'"
  t "the file has exactly 4 lines" bash -c "[ \$(wc -l < $f) -eq 4 ]"
  t "no Vim swap file is left behind (you quit cleanly)" bash -c "! ls /root/practice/.motd.txt.sw? 2>/dev/null"
}
