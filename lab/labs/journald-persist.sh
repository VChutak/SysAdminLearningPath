# title: Keep the journal across reboots, with a size cap
# machine: ubuntu
setup() {
  mkdir -p /etc/systemd/journald.conf.d; rm -f /etc/systemd/journald.conf.d/*.conf
  printf '[Journal]\nStorage=volatile\n' > /etc/systemd/journald.conf.d/00-lab-volatile.conf
  systemctl restart systemd-journald; rm -rf /var/log/journal
}
check() {
  local cfg; cfg=$(systemd-analyze cat-config systemd/journald.conf 2>/dev/null | grep -v '^#')
  t "the effective setting is Storage=persistent" bash -c "grep -E '^Storage=' <<<'$cfg' | tail -1 | grep -qx Storage=persistent"
  t "the journal may use at most 200M on disk (SystemMaxUse=200M)" bash -c "grep -E '^SystemMaxUse=' <<<'$cfg' | tail -1 | grep -qx SystemMaxUse=200M"
  t "the change is a drop-in in /etc/systemd/journald.conf.d/" bash -c "grep -ls 'persistent' /etc/systemd/journald.conf.d/*.conf"
  t "journald is writing to /var/log/journal now" bash -c "find /var/log/journal -name '*.journal' | grep -q ."
}
