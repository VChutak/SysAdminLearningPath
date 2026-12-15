# title: Exit status: a script that answers yes or no
# machine: ubuntu
check() {
  local s=/root/answers/user-exists.sh
  t "$s exists and is executable" test -x "$s"
  t "exits 0 for a user that exists (root)" "$s" root
  t "exits 1 for a user that does not exist" bash -c "$s nosuchuser42; [ \$? -eq 1 ]"
  t "prints nothing on standard output" bash -c "[ -z \"\$($s root; $s nosuchuser42)\" ]"
  t "exits 2 when called without an argument" bash -c "$s; [ \$? -eq 2 ]"
}
