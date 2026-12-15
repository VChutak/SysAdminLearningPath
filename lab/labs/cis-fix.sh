# title: Fix the findings of a hardening scan
# machine: ubuntu
setup() {
  printf 'PermitRootLogin yes\n' > /etc/ssh/sshd_config.d/10-legacy.conf
  chmod 644 /etc/shadow
  sed -i -E 's/^PASS_MAX_DAYS.*/PASS_MAX_DAYS\t99999/' /etc/login.defs
  printf '[Unit]\nDescription=Legacy telnet-style service\n\n[Service]\nExecStart=/usr/bin/python3 -m http.server 2323\n\n[Install]\nWantedBy=multi-user.target\n' > /usr/lib/systemd/system/legacy-telnet.service
  systemctl daemon-reload; systemctl unmask -q legacy-telnet 2>/dev/null; systemctl enable -q --now legacy-telnet
  mkdir -p /srv/shared; chmod 0777 /srv/shared
  grep -ls 'accept_redirects' /etc/sysctl.d/*.conf 2>/dev/null | xargs -r rm -f
  sysctl -qw net.ipv4.conf.all.accept_redirects=1   # per network namespace: safe in a container
  cat > /root/scan-report.txt <<'R'
Hardening scan, profile: lab baseline (CIS-style). Result: 6 rules FAILED.

FAIL  sshd_disable_root_login        SSH must not allow root to log in (PermitRootLogin no)
FAIL  file_permissions_etc_shadow    /etc/shadow must be mode 0640 or stricter, owner root, group shadow
FAIL  accounts_maximum_age_login_defs  New passwords must expire within 365 days (PASS_MAX_DAYS)
FAIL  service_legacy_telnet_disabled The legacy-telnet service must be stopped and unable to start again
FAIL  dir_perms_world_writable_sticky_bits  World-writable directories must have the sticky bit (/srv/shared)
FAIL  sysctl_net_ipv4_conf_all_accept_redirects  ICMP redirects must be ignored (net.ipv4.conf.all.accept_redirects = 0), persistently
R
  echo "Read /root/scan-report.txt and fix every finding."
}
check() {
  t "sshd_disable_root_login: sshd -T says permitrootlogin no" bash -c "sshd -T 2>/dev/null | grep -qx 'permitrootlogin no'"
  t "file_permissions_etc_shadow: 640 or stricter, root:shadow" bash -c "[ \$(( 0\$(stat -c %a /etc/shadow) & 0137 )) -eq 0 ] && [ \"\$(stat -c %U:%G /etc/shadow)\" = root:shadow ]"
  t "accounts_maximum_age_login_defs: PASS_MAX_DAYS 365 or less" bash -c "v=\$(awk '/^PASS_MAX_DAYS/{print \$2}' /etc/login.defs); [ -n \"\$v\" ] && [ \$v -le 365 ]"
  t "service_legacy_telnet_disabled: stopped and masked" bash -c "! systemctl is-active -q legacy-telnet && [ \"\$(systemctl is-enabled legacy-telnet 2>/dev/null)\" = masked ]"
  t "dir_perms_world_writable_sticky_bits: /srv/shared has the sticky bit" test -k /srv/shared
  t "sysctl_net_ipv4_conf_all_accept_redirects: 0 now" bash -c "[ \$(sysctl -n net.ipv4.conf.all.accept_redirects) = 0 ]"
  t "and in a file in /etc/sysctl.d/" bash -c "grep -hsE '^\s*net\.ipv4\.conf\.all\.accept_redirects\s*=\s*0\s*\$' /etc/sysctl.d/*.conf | grep -q ."
}
