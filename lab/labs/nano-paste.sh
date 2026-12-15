# title: Paste a script without wrecking its indentation
# machine: ubuntu
setup() { mkdir -p /root/practice; rm -f /root/practice/diskwarn.py; }
check() {
  local f=/root/practice/diskwarn.py
  t "$f exists" test -s "$f"
  t "indentation is spaces only, no tabs" bash -c "! grep -qP '\\t' $f"
  t "the nested if is indented 8 spaces, as in the note" grep -qE '^        if pct >= 90:' "$f"
  t "it runs and prints a line for /" bash -c "python3 $f | grep -qE '^/ [0-9]+%'"
}
