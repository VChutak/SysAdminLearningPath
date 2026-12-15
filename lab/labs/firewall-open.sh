# title: Open only what the server needs
# machine: rhel
# needs: vm
setup() {
  if is_distro rhel; then systemctl enable -q --now firewalld; firewall-cmd -q --permanent --remove-service=http --remove-service=https 2>/dev/null; firewall-cmd -q --permanent --remove-port=8443/tcp 2>/dev/null; firewall-cmd -q --permanent --add-service=cockpit 2>/dev/null; firewall-cmd -q --reload
  else ufw --force reset >/dev/null; fi
}
check() {
  if is_distro rhel; then
    local z; z=$(firewall-cmd --get-default-zone)
    t "ssh, http and https are allowed permanently" bash -c "s=\$(firewall-cmd --permanent --zone=$z --list-services); [[ \$s == *ssh* && \$s == *http* && \$s == *https* ]]"
    t "port 8443/tcp is open permanently" bash -c "firewall-cmd --permanent --zone=$z --list-ports | grep -qw 8443/tcp"
    t "cockpit is no longer allowed" bash -c "! firewall-cmd --permanent --zone=$z --list-services | grep -qw cockpit"
    t "the running firewall matches the permanent one" bash -c "[ \"\$(firewall-cmd --zone=$z --list-all)\" = \"\$(firewall-cmd --permanent --zone=$z --list-all)\" ]"
  else
    t "ufw is active" bash -c "ufw status | grep -q 'Status: active'"
    t "incoming traffic is denied by default" bash -c "ufw status verbose | grep -q 'deny (incoming)'"
    t "22, 80, 443 and 8443/tcp are allowed" bash -c "s=\$(ufw status); for p in 22 80 443 8443; do grep -qE \"^(\$p|OpenSSH|Nginx Full)[/ ]\" <<<\"\$s\" || grep -q \"\$p\" <<<\"\$s\" || exit 1; done"
  fi
}
