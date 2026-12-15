# title: Operators and text objects on a config
# machine: ubuntu
setup() {
  mkdir -p /root/practice
  {
    echo '# app.conf'
    echo 'name = "orders-staging"'
    echo 'listen = "0.0.0.0:8080"'
    echo 'workers = 4'
    echo '[legacy]'
    for i in $(seq 1 9); do echo "old_option_$i = true"; done
    echo '[logging]'
    echo 'level = "debug"'
    echo 'path = "/var/log/app/app.log"'
  } > /root/practice/app.conf
}
check() {
  local f=/root/practice/app.conf
  t "name is \"orders-prod\" (change inside the quotes: ci\")" grep -qx 'name = "orders-prod"' "$f"
  t "the [legacy] section and its 9 options are gone" bash -c "! grep -qE 'legacy|old_option' $f"
  t "level is \"warning\"" grep -qx 'level = "warning"' "$f"
  t "the workers line now comes before the listen line" bash -c "[ \$(grep -n '^workers' $f | cut -d: -f1) -lt \$(grep -n '^listen' $f | cut -d: -f1) ]"
  t "everything else is unchanged (7 lines in total)" bash -c "[ \$(wc -l < $f) -eq 7 ] && grep -qx 'path = \"/var/log/app/app.log\"' $f && grep -qx '\\[logging\\]' $f"
}
