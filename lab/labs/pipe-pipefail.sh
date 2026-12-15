# title: A pipeline that does not hide failures
# machine: ubuntu
check() {
  local f=/root/practice/report.sh
  t "$f exists and is executable" test -x "$f"
  t "it prints the line count of the file given as \$1" bash -c "[ \"\$($f /etc/passwd)\" = \"\$(wc -l < /etc/passwd)\" ]"
  t "it exits non-zero when the file does not exist (the cat in the pipe failed)" bash -c "! $f /nonexistent 2>/dev/null"
  t "it uses a pipeline (cat ... | wc -l), not a single command" grep -qE 'cat .*\\| *wc' "$f"
}
