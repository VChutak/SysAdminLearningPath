# title: A host firewall with nftables
# machine: ubuntu
setup() {
  nft flush ruleset; systemctl disable -q nftables 2>/dev/null
  printf '#!/usr/sbin/nft -f\nflush ruleset\n' > /etc/nftables.conf
  systemctl stop 'lab-fw-*' 2>/dev/null; ip netns del fw-ok 2>/dev/null; ip netns del fw-bad 2>/dev/null
  # two client machines: 10.70.1.2 (the admin network) and 10.70.2.2 (anywhere else)
  local n i=1; for n in fw-ok fw-bad; do
    ip netns add "$n"; ip link add "v$n" type veth peer name eth0 netns "$n"
    ip addr add "10.70.$i.1/24" dev "v$n"; ip link set "v$n" up
    ip -n "$n" addr add "10.70.$i.2/24" dev eth0; ip -n "$n" link set eth0 up; ip -n "$n" link set lo up
    ip -n "$n" route add default via "10.70.$i.1"; i=$((i + 1))
  done
  local p; for p in 8090 8453 9000; do systemd-run -q --unit "lab-fw-$p" python3 -m http.server "$p" --directory /tmp; done
  echo "Services listen on 8090, 8453 and 9000. Clients: ip netns exec fw-ok|fw-bad curl http://10.70.1.1:PORT/"
}
check() {
  # shellcheck disable=SC2329  # passed to t through declare -f
  probe() { ip netns exec "$1" curl -s -o /dev/null --max-time 2 "http://$2:$3/"; }
  t "/etc/nftables.conf is valid (nft -c -f)" nft -c -f /etc/nftables.conf
  t "nftables.service is enabled, so the rules load at boot" systemctl is-enabled -q nftables
  systemctl restart nftables 2>/dev/null
  t "after a restart of nftables, the input chain's policy is drop" bash -c "nft list ruleset | grep -E 'hook input' | grep -q 'policy drop'"
  t "port 8090 is open to everyone" bash -c "$(declare -f probe); probe fw-ok 10.70.1.1 8090 && probe fw-bad 10.70.2.1 8090"
  t "port 8453 is open to the admin network 10.70.1.0/24" bash -c "$(declare -f probe); probe fw-ok 10.70.1.1 8453"
  t "port 8453 is closed to everyone else" bash -c "$(declare -f probe); ! probe fw-bad 10.70.2.1 8453"
  t "port 9000 is closed to everyone" bash -c "$(declare -f probe); ! probe fw-ok 10.70.1.1 9000 && ! probe fw-bad 10.70.2.1 9000"
  t "ping still works (ICMP allowed)" ip netns exec fw-bad ping -c 1 -W 2 10.70.2.1
  t "ssh (port 22) is still allowed" bash -c "ip netns exec fw-bad timeout 3 bash -c 'exec 3<>/dev/tcp/10.70.2.1/22'"
  t "this machine can still make outgoing connections (replies are let back in)" bash -c "ip netns exec fw-ok python3 -m http.server 9999 --bind 10.70.1.2 >/dev/null 2>&1 & sleep 1; curl -s -o /dev/null --max-time 2 http://10.70.1.2:9999/; r=\$?; kill %1; exit \$r"
}
