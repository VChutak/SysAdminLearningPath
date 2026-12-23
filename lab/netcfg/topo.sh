#!/usr/bin/env bash
# Builds the lab network inside the container: two FRRouting routers (r1, r2)
# running OSPF, a LAN host behind each, and a management network that this
# namespace (the "automation server") uses to reach the routers over SSH.
#
#   h1 192.168.10.10 -- r1 ==== 10.40.12.0/30 ==== r2 -- h2 192.168.20.10
#                        |                          |
#                    10.40.99.11   mgmt bridge   10.40.99.12   (this namespace: 10.40.99.1)
set -euo pipefail
L=/lab; V=/var/lab; mkdir -p $V/keys /var/log/netcfg
[ -f /run/frr/r1/zebra.pid ] && { echo "already running; to start again: ./reset.sh"; exit 0; }
for n in r1 r2 h1 h2; do ip netns add $n 2>/dev/null || true; ip -n $n link set lo up; done
link() { ip link add "$2" netns "$1" type veth peer name "$4" netns "$3" 2>/dev/null || true; }
link r1 eth-r2 r2 eth-r1
link r1 eth-lan h1 eth0
link r2 eth-lan h2 eth0
ip link show br-mgmt >/dev/null 2>&1 || ip link add br-mgmt type bridge
ip addr replace 10.40.99.1/24 dev br-mgmt; ip link set br-mgmt up
for r in r1 r2; do
  ip link add mgmt netns $r type veth peer name m-$r 2>/dev/null || true
  ip link set m-$r master br-mgmt up
  for i in eth-r1 eth-r2 eth-lan mgmt; do ip -n $r link set $i up 2>/dev/null || true; done
  ip netns exec $r sysctl -qw net.ipv4.ip_forward=1
done
ip -n h1 addr replace 192.168.10.10/24 dev eth0; ip -n h1 link set eth0 up; ip -n h1 route replace default via 192.168.10.1
ip -n h2 addr replace 192.168.20.10/24 dev eth0; ip -n h2 link set eth0 up; ip -n h2 route replace default via 192.168.20.1

# SSH keys and the netops user: on the routers, netops (key only) lands in the router's
# CLI, the way a network engineer or an automation tool logs in to a device.
id netops >/dev/null 2>&1 || useradd -m -s /bin/bash -G frrvty netops
usermod -p "*" netops   # no password at all, but not "locked": keys only
[ -f $V/keys/netops ] || ssh-keygen -q -t ed25519 -N "" -C netops@automation -f $V/keys/netops
[ -f $V/keys/host_ed25519 ] || ssh-keygen -q -t ed25519 -N "" -f $V/keys/host_ed25519
install -m 644 $V/keys/netops.pub $V/keys/authorized_keys
mkdir -p /run/sshd

# Each router: FRRouting (one instance per router, -N keeps their files apart
# under /etc/frr/rN and /run/frr/rN), starting from the intended config, plus
# its SSH server. See router-start.sh.
for r in r1 r2; do
  ip netns exec $r unshare --uts $L/router-start.sh $r
done
printf 'Host r1\n  HostName 10.40.99.11\nHost r2\n  HostName 10.40.99.12\nHost r1 r2\n  User netops\n  IdentityFile %s/keys/netops\n  StrictHostKeyChecking accept-new\n  UserKnownHostsFile %s/keys/known_hosts\n' $V $V > $V/ssh_config
echo "lab ready: r1 and r2 run OSPF; ssh -F $V/ssh_config r1 opens r1's CLI"
