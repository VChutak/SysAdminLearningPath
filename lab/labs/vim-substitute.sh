# title: Replace and delete across a long file
# machine: ubuntu
setup() {
  mkdir -p /root/practice
  local i
  {
    for i in $(seq 1 120); do
      echo "upstream pool$i { server db-old.internal:5432; }"
      echo "# db-old.internal is mentioned in this comment on purpose"
      [ $((i % 3)) -eq 0 ] && echo "#debug pool$i verbose=1"
    done
  } > /root/practice/pools.conf
}
check() {
  local f=/root/practice/pools.conf
  t "every upstream line now uses db-new.internal" bash -c "[ \$(grep -c '^upstream.*db-new.internal:5432' $f) -eq 120 ]"
  t "the comments still say db-old.internal (only upstream lines changed)" bash -c "[ \$(grep -c '^# db-old.internal' $f) -eq 120 ]"
  t "all 40 #debug lines are deleted" bash -c "! grep -q '^#debug' $f"
  t "nothing else was lost (240 lines)" bash -c "[ \$(wc -l < $f) -eq 240 ]"
}
