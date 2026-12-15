# title: Fix a UID mismatch after a migration
# machine: ubuntu
setup() {
  userdel -r pat 2>/dev/null; rm -rf /srv/share
  useradd -m -u 1600 -s /bin/bash pat
  mkdir -p /srv/share/pat; echo report > /srv/share/pat/report.txt; echo notes > /srv/share/pat/notes.txt
  chown -R 1500:1500 /srv/share/pat
}
check() {
  t "pat now has UID 1500 (the UID the files on the share use)" bash -c "[ \"\$(id -u pat)\" = 1500 ]"
  t "the share files show pat as owner (no bare numbers)" bash -c "[ -z \"\$(find /srv/share/pat ! -user pat)\" ]"
  t "pat's home directory and files belong to pat too" bash -c "[ -z \"\$(find /home/pat ! -user pat)\" ]"
  t "pat can write to the share" runuser -u pat -- touch /srv/share/pat/.w
}
