#!/usr/bin/env bash
# topo.sh: runs inside the netsec container and builds the network.
#
#   users LAN 10.20.10.0/24 on switch br0      servers 10.20.20.0/24
#   h1, h2 (DHCP), prn (printer), home-rtr      srv: web 80, ssh 22, db 5432
#        |                                         |
#      [br0] --- p-r1 --- r1 (router, DHCP, ACLs) -+
#                              |
#                         mgmt 10.20.99.0/24: RADIUS, syslog, SNMP manager, NetFlow collector
#
# The container's own namespace is the switch. Every other device is a network
# namespace: run a command in one with `ip netns exec NAME ...` (or ../n.sh NAME ...).
set -euo pipefail
umask 022
mkdir -p /var/lab /var/log/netdev /var/nfcap
# names for every lab address, and no outside DNS: lookups stay inside the lab
cat >> /etc/hosts <<'HOSTS'
10.20.10.1 r1-users
10.20.20.1 r1-servers
10.20.99.1 r1-mgmt
10.20.20.10 srv
10.20.99.10 mgmt
HOSTS
echo "nameserver 127.0.0.1" > /etc/resolv.conf
mkdir -p /etc/dhcp/dhclient-enter-hooks.d
echo 'make_resolv_conf() { :; }' > /etc/dhcp/dhclient-enter-hooks.d/lab-no-dns   # dhclient leaves resolv.conf alone
for n in r1 h1 h2 prn homertr srv mgmt; do ip netns add "$n"; ip -n "$n" link set lo up; done

# the switch: a Linux bridge, one port per device
ip link add br0 type bridge
ip link set br0 up
port() {  # port NAME NS MAC
  ip link add "p-$1" type veth peer name eth0 netns "$2"
  ip link set "p-$1" master br0 up
  ip -n "$2" link set eth0 address "$3"
  ip -n "$2" link set eth0 up
}
port r1      r1      02:00:00:00:00:01
port h1      h1      02:00:00:00:00:11
port h2      h2      02:00:00:00:00:12
port prn     prn     02:00:00:00:00:50
port homertr homertr 02:00:00:00:00:66
ip -n r1 link set eth0 name users
ip -n r1 addr add 10.20.10.1/24 dev users
ip -n prn addr add 10.20.10.50/24 dev eth0
ip -n prn route add default via 10.20.10.1
ip -n homertr addr add 192.168.0.1/24 dev eth0   # a home router: thinks it is 192.168.0.1

# point-to-point links from r1 to the servers and the management network
p2p() {  # p2p NS IFNAME_ON_R1 R1_ADDR NS_ADDR
  ip link add "$2" netns r1 type veth peer name eth0 netns "$1"
  ip -n r1 addr add "$3/24" dev "$2"; ip -n r1 link set "$2" up
  ip -n "$1" addr add "$4/24" dev eth0; ip -n "$1" link set eth0 up
  ip -n "$1" route add default via "$3"
}
p2p srv  servers 10.20.20.1 10.20.20.10
p2p mgmt mgmt    10.20.99.1 10.20.99.10
ip netns exec r1 sysctl -qw net.ipv4.ip_forward=1
for n in h1 h2 prn homertr srv mgmt; do ip netns exec "$n" sysctl -qw net.ipv4.ip_forward=0; done   # hosts do not route

# services
ssh-keygen -A >/dev/null
mkdir -p /run/sshd
sshd_in() { ip netns exec "$1" /usr/sbin/sshd -o PidFile="/run/sshd-$1.pid" -o PasswordAuthentication=no -E "/var/log/sshd-$1.log"; }
sshd_in srv; sshd_in r1
ip netns exec srv bash -c 'cd /var/lab && nohup python3 -m http.server 80 >/dev/null 2>&1 &'
ip netns exec srv bash -c 'nohup nc -lk -p 5432 >/dev/null 2>&1 &'

# r1: the company DHCP server for the users LAN (answers after 2 s, like a
# central server behind a relay)
ip netns exec r1 dnsmasq --conf-file=/lab/conf/dnsmasq-r1.conf
# r1: SNMP agent, configured the way many devices ship (v2c community "public")
ip netns exec r1 snmpd -C -c /lab/conf/snmpd-r1.conf -p /run/snmpd-r1.pid -Lf /var/log/snmpd-r1.log
# r1: flow export of routed traffic to the collector
ip netns exec r1 pmacctd -f /lab/conf/pmacctd-r1.conf

# mgmt: syslog collector (one file per device), RADIUS server, NetFlow collector
ip netns exec mgmt rsyslogd -f /lab/conf/rsyslog-collector.conf -i /run/rsyslog-mgmt.pid
R=/etc/freeradius/3.0
cat /lab/conf/radius-clients.conf >> $R/clients.conf
cat /lab/conf/radius-users $R/mods-config/files/authorize > /tmp/authorize && mv /tmp/authorize $R/mods-config/files/authorize
sed -i 's/^\(\s*auth\s*=\s*\)no/\1yes/' $R/radiusd.conf   # log decisions, never the passwords tried
ip netns exec mgmt freeradius -i 10.20.99.10 -p 1812   # IPv4 only: the namespaces have no IPv6
ip netns exec mgmt nfcapd -D -w /var/nfcap -p 2055 -t 60 -P /run/nfcapd.pid

# r1 sends its own log lines to the collector over the network (UDP 514)
ip netns exec r1 bash -c 'nohup /lab/r1-syslog.sh >/dev/null 2>&1 &'
echo "topology built"
