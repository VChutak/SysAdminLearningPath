# title: Your own bin directory on the PATH
# machine: ubuntu
setup() { rm -rf /home/student/bin; sed -i '/student-bin-lab/d' /home/student/.bashrc /home/student/.profile 2>/dev/null || true; }
check() {
  t "/home/student/bin/hello-lab exists, owned by student" bash -c '[ "$(stat -c %U /home/student/bin/hello-lab)" = student ]'
  t "hello-lab is executable" test -x /home/student/bin/hello-lab
  t "student can run it by name in a new login shell" bash -c 'runuser -u student -- bash -lc "command -v hello-lab" | grep -qx /home/student/bin/hello-lab'
  t "it prints: hello from my bin" bash -c 'runuser -u student -- bash -lc hello-lab | grep -qx "hello from my bin"'
  t "the system commands still come first (ls is /usr/bin/ls)" bash -c 'runuser -u student -- bash -lc "command -v ls" | grep -qx /usr/bin/ls'
}
