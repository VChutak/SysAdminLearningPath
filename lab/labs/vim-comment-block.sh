# title: Comment out a block, uncomment another
# machine: ubuntu
setup() {
  mkdir -p /root/practice
  {
    echo 'server {'
    echo '    listen 80;'
    for i in $(seq 1 6); do echo "    location /old$i { return 410; }"; done
    for i in $(seq 1 4); do echo "#    location /new$i { proxy_pass http://app; }"; done
    echo '}'
  } > /root/practice/site.conf
}
check() {
  local f=/root/practice/site.conf
  t "all six /old locations are commented with # at the start of the line" bash -c "[ \$(grep -cE '^#\\s*location /old' $f) -eq 6 ]"
  t "all four /new locations are uncommented" bash -c "[ \$(grep -cE '^\\s+location /new' $f) -eq 4 ] && ! grep -q '^#.*/new' $f"
  t "listen and the braces are untouched" bash -c "grep -qx '    listen 80;' $f && [ \"\$(head -n1 $f)\" = 'server {' ] && [ \"\$(tail -n1 $f)\" = '}' ]"
}
