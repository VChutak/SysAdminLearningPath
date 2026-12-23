#!/usr/bin/env bash
# reset.sh: stop both routers, remove the lab network and build it again from
# the intended configs. Backups in /var/lab/backups are kept.
cd "$(dirname "$0")"
for r in r1 r2; do
  for f in /run/frr/$r/*.pid /run/sshd-$r.pid; do [ -f "$f" ] && kill "$(cat "$f")" 2>/dev/null; done
  rm -rf /etc/frr/$r /run/frr/$r
done
sleep 1
for n in r1 r2 h1 h2; do ip netns del $n 2>/dev/null; done
ip link del br-mgmt 2>/dev/null
./topo.sh
