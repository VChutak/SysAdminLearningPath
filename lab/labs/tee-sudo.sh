# title: Write to a root file with sudo tee
# machine: ubuntu
setup() { grep -v 'db01.internal' /etc/hosts > /tmp/hosts.lab; cat /tmp/hosts.lab > /etc/hosts; rm -f /tmp/hosts.lab; }
check() {
  t "/etc/hosts has the line '10.0.0.5 db01.internal' exactly once" bash -c "[ \$(grep -cE '^10\\.0\\.0\\.5[[:space:]]+db01\\.internal\$' /etc/hosts) -eq 1 ]"
  t "the rest of /etc/hosts is still there (localhost)" grep -q localhost /etc/hosts
  t "/etc/hosts is still root-owned, mode 644" bash -c "[ \"\$(stat -c %U:%a /etc/hosts)\" = root:644 ]"
  t "student did it with sudo tee (the journal shows it)" bash -c "journalctl _COMM=sudo --no-pager 2>/dev/null | grep -q 'student.*COMMAND=/usr/bin/tee'"
}
