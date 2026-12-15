# title: Write a file with exactly the right quoting
# machine: ubuntu
setup() { rm -rf /etc/lab-literals; mkdir -p /etc/lab-literals; }
check() {
  local f=/etc/lab-literals/app.conf
  t "$f exists" test -s "$f"
  t "line 1: host= followed by this machine's real hostname (expanded)" bash -c "[ \"\$(sed -n 1p $f)\" = \"host=\$(hostname)\" ]"
  t "line 2: path_literal=\$PATH, the dollar sign kept, not expanded" bash -c "[ \"\$(sed -n 2p $f)\" = 'path_literal=\$PATH' ]"
  t "line 3: greeting=It's \"quoted\"" bash -c "[ \"\$(sed -n 3p $f)\" = 'greeting=It'\\''s \"quoted\"' ]"
  t "line 4: columns=a, a real tab character, then b" bash -c "[ \"\$(sed -n 4p $f)\" = \"columns=a\$(printf '\\t')b\" ]"
  t "line 5: total= the sum of 08 and 09 (decimal)" bash -c "[ \"\$(sed -n 5p $f)\" = total=17 ]"
  t "nothing else in the file" bash -c "[ \$(wc -l < $f) -eq 5 ]"
}
