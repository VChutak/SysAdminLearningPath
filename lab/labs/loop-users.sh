# title: Create users from a CSV file
# machine: ubuntu
setup() {
  local u; awk -F: '$1 ~ /^lu_/{print $1}' /etc/passwd | while read -r u; do userdel -r "$u" 2>/dev/null; done
  groupdel lu_ops 2>/dev/null; groupdel lu_dev 2>/dev/null; rm -f /usr/local/bin/mkusers
  printf 'user,full name,group\nlu_anna,Anna Berg,lu_ops\nlu_bob,Bob Stone,lu_dev\nlu_carol,Carol de Vries,lu_ops' > /root/people.csv
  echo "The list is /root/people.csv (look at its last line carefully)"
}
check() {
  local s=/usr/local/bin/mkusers
  t "$s is executable" test -x "$s"
  t "it runs on /root/people.csv without error" bash -c "$s /root/people.csv >/dev/null 2>&1"
  t "lu_anna, lu_bob and lu_carol exist (the last line has no newline)" bash -c "id lu_anna && id lu_bob && id lu_carol"
  t "each has their full name as the comment (GECOS)" bash -c "[ \"\$(getent passwd lu_carol | cut -d: -f5)\" = 'Carol de Vries' ] && [ \"\$(getent passwd lu_anna | cut -d: -f5)\" = 'Anna Berg' ]"
  t "and is in the group from the file" bash -c "id -nG lu_anna | grep -qw lu_ops && id -nG lu_bob | grep -qw lu_dev"
  t "the header line did not create a user" bash -c "! id user"
  t "running it again is safe: exit 0 and nothing changes" bash -c "$s /root/people.csv >/dev/null 2>&1"
  printf 'user,full name,group\nlu_dave,Dave O Neil,lu_dev\n' > /tmp/lab-people2.csv
  t "it works on another file too (lu_dave in lu_dev)" bash -c "$s /tmp/lab-people2.csv >/dev/null 2>&1 && id -nG lu_dave | grep -qw lu_dev"
}
