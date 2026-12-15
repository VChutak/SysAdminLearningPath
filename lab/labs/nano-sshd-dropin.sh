# title: A safe sshd change with a drop-in file
# machine: ubuntu
setup() { rm -f /etc/ssh/sshd_config.d/10-lab.conf; mkdir -p /run/sshd; }
check() {
  local f=/etc/ssh/sshd_config.d/10-lab.conf
  t "$f exists, owned by root, mode 644 or stricter" bash -c "[ \"\$(stat -c %U $f)\" = root ] && [ \$(( 0\$(stat -c %a $f) & 022 )) -eq 0 ]"
  t "sshd -t finds no errors" sshd -t
  t "sshd now refuses passwords (PasswordAuthentication no)" bash -c "sshd -T | grep -qx 'passwordauthentication no'"
  t "MaxAuthTries is 3" bash -c "sshd -T | grep -qx 'maxauthtries 3'"
  t "the main sshd_config was not edited" bash -c "! grep -qiE '^\\s*maxauthtries' /etc/ssh/sshd_config"
}
