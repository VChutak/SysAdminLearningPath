# title: Split and merge output and errors
# machine: ubuntu
setup() {
  mkdir -p /root/practice; rm -f /root/practice/{out,err,all}.log
  cat > /root/practice/noisy.sh <<'S'
#!/bin/bash
for i in 1 2 3; do echo "ok line $i"; echo "error line $i" >&2; done
S
  chmod 755 /root/practice/noisy.sh
}
check() {
  local d=/root/practice
  t "out.log holds only the 3 ok lines" bash -c "[ \$(grep -c '^ok line' $d/out.log) -eq 3 ] && ! grep -q error $d/out.log"
  t "err.log holds only the 3 error lines" bash -c "[ \$(grep -c '^error line' $d/err.log) -eq 3 ] && ! grep -q '^ok' $d/err.log"
  t "all.log has both, from two runs appended (12 lines)" bash -c "[ \$(wc -l < $d/all.log) -eq 12 ] && [ \$(grep -c '^ok' $d/all.log) -eq 6 ]"
}
