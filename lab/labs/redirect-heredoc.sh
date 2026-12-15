# title: A here-document that keeps $ literal
# machine: ubuntu
check() {
  local f=/root/practice/greet.sh
  t "$f exists and is executable" test -x "$f"
  t "line 2 is the literal text: echo \"Hello \$USER, today is \$(date +%A)\"" bash -c "sed -n 2p $f | grep -qxF 'echo \"Hello \$USER, today is \$(date +%A)\"'"
  t "run by student, it greets student" bash -c "runuser -u student -- bash -s < $f | grep -q '^Hello student, today is '"
}
