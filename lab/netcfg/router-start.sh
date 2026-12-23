#!/usr/bin/env bash
# router-start.sh ROUTER: start one router's FRRouting daemons and its SSH
# server. topo.sh runs it inside the router's network namespace and in a UTS
# namespace of its own, so the router's hostname is r1 or r2 everywhere.
set -euo pipefail
r=$1; L=/lab; V=/var/lab
hostname "$r"
mkdir -p /etc/frr/$r /run/frr/$r; chown frr:frr /run/frr/$r
chgrp frrvty /etc/frr; chmod 750 /etc/frr                  # the CLI group may enter /etc/frr
chown frr:frrvty /etc/frr/$r; chmod 2775 /etc/frr/$r     # netops (group frrvty) may save the config
[ -f /etc/frr/$r/frr.conf ] || install -o frr -g frrvty -m 660 $L/intended/$r.conf /etc/frr/$r/frr.conf
printf 'service integrated-vtysh-config\n' > /etc/frr/$r/vtysh.conf; chmod 644 /etc/frr/$r/vtysh.conf
for d in zebra staticd ospfd; do
  /usr/lib/frr/$d -N $r -d -F traditional -A 127.0.0.1 --log file:/var/log/netcfg/$r-$d.log 2>/dev/null
done
sleep 1; vtysh -N $r -b >/dev/null
a=$(ip -4 -o addr show dev mgmt | awk '{sub(/\/.*/,"",$4); print $4}')
cat > $V/sshd-$r.conf <<EOC
ListenAddress $a
HostKey $V/keys/host_ed25519
PidFile /run/sshd-$r.pid
AuthorizedKeysFile $V/keys/authorized_keys
PasswordAuthentication no
KbdInteractiveAuthentication no
UsePAM no
AllowUsers netops
Match User netops
    ForceCommand $L/router-shell.sh $r
EOC
/usr/sbin/sshd -f $V/sshd-$r.conf -E /var/log/netcfg/sshd-$r.log
