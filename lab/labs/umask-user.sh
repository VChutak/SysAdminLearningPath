# title: A stricter umask for one user
# machine: ubuntu
check() {
  t "a new file student creates in a login shell is mode 640" bash -c "runuser -u student -- bash -lic 'rm -f /tmp/um.f; touch /tmp/um.f; stat -c %a /tmp/um.f' 2>/dev/null | grep -qx 640"
  t "a new directory is mode 750" bash -c "runuser -u student -- bash -lic 'rm -rf /tmp/um.d; mkdir /tmp/um.d; stat -c %a /tmp/um.d' 2>/dev/null | grep -qx 750"
  t "other users keep the default (root's new files are 644)" bash -c "bash -lc 'rm -f /tmp/um.r; touch /tmp/um.r; stat -c %a /tmp/um.r' | grep -qx 644"
  rm -rf /tmp/um.f /tmp/um.d /tmp/um.r
}
