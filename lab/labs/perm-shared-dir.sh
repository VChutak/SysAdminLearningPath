# title: A shared team directory that behaves
# machine: ubuntu
setup() {
  getent group team >/dev/null || groupadd team
  for u in alice bob; do id $u >/dev/null 2>&1 || useradd -m -s /bin/bash -G team $u; done
  rm -rf /srv/team
}
check() {
  local d=/srv/team
  t "$d belongs to group team" bash -c "[ \"\$(stat -c %G $d)\" = team ]"
  t "mode 3770: group rwx, others nothing, setgid and sticky" bash -c "[ \"\$(stat -c %a $d)\" = 3770 ]"
  t "a file alice creates gets group team" bash -c "runuser -u alice -- sh -c 'umask 002; echo hi > $d/alice.txt' && [ \"\$(stat -c %G $d/alice.txt)\" = team ]"
  t "bob can read alice's file (group read)" runuser -u bob -- cat $d/alice.txt
  t "bob cannot delete alice's file (sticky)" bash -c "! runuser -u bob -- rm -f $d/alice.txt; [ -e $d/alice.txt ]"
  t "student cannot get in" bash -c "! runuser -u student -- ls $d"
  rm -f $d/alice.txt
}
