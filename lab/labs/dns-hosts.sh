# title: Point a name at an address locally
# machine: ubuntu
setup() { local h; h=$(grep -v 'app.internal' /etc/hosts); printf '%s\n' "$h" > /etc/hosts; mkdir -p /root/answers; rm -f /root/answers/dns.txt; }
check() {
  t "app.internal resolves to 10.20.30.40 for every program (getent)" bash -c "getent hosts app.internal | grep -q '^10.20.30.40 '"
  t "/root/answers/dns.txt says which tool skips /etc/hosts: dig or getent" bash -c "grep -qix dig /root/answers/dns.txt"
}
