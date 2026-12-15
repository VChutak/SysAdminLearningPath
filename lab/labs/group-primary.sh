# title: Change a user's primary group
# machine: ubuntu
setup() {
  for g in analytics dev docs; do getent group $g >/dev/null || groupadd $g; done
  id sam >/dev/null 2>&1 || useradd -m -s /bin/bash sam
  usermod -g sam -G dev sam 2>/dev/null || { groupadd sam 2>/dev/null; usermod -g sam -G dev sam; }
}
check() {
  t "sam's primary group is analytics" bash -c "[ \"\$(id -gn sam)\" = analytics ]"
  t "sam is still in dev" bash -c "id -nG sam | grep -qw dev"
  t "sam is also in docs" bash -c "id -nG sam | grep -qw docs"
  t "a file sam creates now belongs to group analytics" bash -c "runuser -u sam -- touch /tmp/sam.t && [ \"\$(stat -c %G /tmp/sam.t)\" = analytics ]; r=\$?; rm -f /tmp/sam.t; exit \$r"
}
