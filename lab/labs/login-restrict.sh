# title: Control who can log in
# machine: ubuntu
setup() {
  getent group sshusers >/dev/null || groupadd sshusers
  id svcacct >/dev/null 2>&1 || useradd -m -s /bin/bash svcacct
  usermod -s /bin/bash svcacct; rm -f /etc/ssh/sshd_config.d/20-allow.conf; mkdir -p /run/sshd
}
check() {
  t "sshd only allows the group sshusers (AllowGroups)" bash -c "sshd -T | grep -qix 'allowgroups sshusers'"
  t "sshd -t finds no errors" sshd -t
  t "student is in sshusers (so you do not lock yourself out)" bash -c "id -nG student | grep -qw sshusers"
  t "svcacct cannot get a shell (nologin)" bash -c "getent passwd svcacct | cut -d: -f7 | grep -qE '/(usr/)?s?bin/(nologin|false)\$'"
  t "svcacct still exists (services may run as it)" id svcacct
}
