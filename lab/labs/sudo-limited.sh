# title: A limited sudo rule in sudoers.d
# machine: ubuntu
setup() {
  id ops >/dev/null 2>&1 || useradd -m -s /bin/bash ops
  rm -f /etc/sudoers.d/ops
}
check() {
  local f=/etc/sudoers.d/ops
  t "$f exists, owned by root, mode 440" bash -c "[ \"\$(stat -c %U:%a $f)\" = root:440 ]"
  t "visudo -c accepts every sudoers file" visudo -c
  t "ops may restart nginx with no password" runuser -u ops -- sudo -n -l /usr/bin/systemctl restart nginx
  t "ops may read the journal with no password" runuser -u ops -- sudo -n -l /usr/bin/journalctl
  t "ops may NOT get a root shell" bash -c '! runuser -u ops -- sudo -n -l /bin/bash'
  t "ops may NOT run other systemctl commands (stop)" bash -c '! runuser -u ops -- sudo -n -l /usr/bin/systemctl stop nginx'
}
