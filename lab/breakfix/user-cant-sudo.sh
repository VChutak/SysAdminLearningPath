# title: New admin can't use sudo
# machine: rhel
# hint: Compare what the user has with what she should have: id priya, and getent group dev.
# hint: usermod -G sets the complete list of supplementary groups. What does that do to groups she already had?
# hint: usermod -aG dev priya puts her back in dev while keeping the admin group. Sessions she already has keep the old groups until she logs in again.
do_break() {
  local admin=wheel; is_distro ubuntu && admin=sudo
  getent group dev >/dev/null || groupadd dev
  id priya >/dev/null 2>&1 || useradd -m -s /bin/bash -G dev priya
  echo 'priya:priya' | chpasswd
  mkdir -p /srv/dev && chgrp dev /srv/dev && chmod 2770 /srv/dev
  usermod -G "$admin" priya
  echo "The admin group on this machine is $admin."
}
verify() {
  local admin=wheel; is_distro ubuntu && admin=sudo
  t "priya is in the $admin group" bash -c "id -nG priya | grep -qw $admin"
  t "priya is back in the dev group" bash -c 'id -nG priya | grep -qw dev'
  t "priya may run commands with sudo" bash -c 'sudo -l -U priya | grep -q "may run"'
  t "priya can write in /srv/dev" bash -c 'runuser -u priya -- touch /srv/dev/.verify && rm -f /srv/dev/.verify'
  t "no sudoers rule was added just for priya" bash -c '! grep -rqs priya /etc/sudoers /etc/sudoers.d'
}
