#!/usr/bin/env bash
# restart.sh r1|r2: restart a router (its FRRouting daemons and SSH). It comes
# back with its SAVED config: anything changed but not saved is gone, as after
# a power cut on a real device.
cd "$(dirname "$0")"
r=${1:?usage: restart.sh r1|r2}
for f in /run/frr/$r/*.pid /run/sshd-$r.pid; do [ -f "$f" ] && kill "$(cat "$f")" 2>/dev/null; done
sleep 2
ip netns exec $r unshare --uts ./router-start.sh $r
echo "$r restarted from /etc/frr/$r/frr.conf"
