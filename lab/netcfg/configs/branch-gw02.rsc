# 2026-12-02 08:14:22 by RouterOS 7.16.2
# software id = LAB0-0000
#
# model = RB5009UG+S+
# Made-up lab config: a MikroTik router at the third branch.
/interface bridge
add name=bridge-lan vlan-filtering=yes
/interface vlan
add interface=bridge-lan name=vlan10-users vlan-id=10
add interface=bridge-lan name=vlan99-mgmt vlan-id=99
/interface list
add name=WAN
add name=LAN
/ip pool
add name=pool-users ranges=10.40.10.100-10.40.10.200
/ip dhcp-server
add address-pool=pool-users interface=vlan10-users lease-time=8h name=dhcp-users
/interface bridge port
add bridge=bridge-lan interface=ether2 pvid=10
add bridge=bridge-lan interface=ether3 pvid=10
add bridge=bridge-lan interface=ether8 comment="trunk to AP"
/interface bridge vlan
add bridge=bridge-lan tagged=bridge-lan,ether8 untagged=ether2,ether3 vlan-ids=10
add bridge=bridge-lan tagged=bridge-lan,ether8 vlan-ids=99
/interface list member
add interface=ether1 list=WAN
add interface=vlan10-users list=LAN
add interface=vlan99-mgmt list=LAN
/ip address
add address=10.40.10.1/24 interface=vlan10-users network=10.40.10.0
add address=10.40.99.1/24 interface=vlan99-mgmt network=10.40.99.0
/ip dhcp-client
add interface=ether1 comment="ISP uses DHCP"
/ip dhcp-server network
add address=10.40.10.0/24 dns-server=10.10.20.53 gateway=10.40.10.1
/ip firewall filter
add action=accept chain=input connection-state=established,related comment="input: replies"
add action=accept chain=input in-interface=vlan99-mgmt protocol=tcp dst-port=22 comment="input: SSH from mgmt"
add action=accept chain=input protocol=icmp
add action=drop chain=input comment="input: drop the rest"
add action=fasttrack-connection chain=forward connection-state=established,related hw-offload=yes
add action=accept chain=forward connection-state=established,related
add action=drop chain=forward connection-state=invalid
add action=accept chain=forward in-interface-list=LAN out-interface-list=WAN comment="LAN to internet"
add action=drop chain=forward comment="forward: drop the rest"
/ip firewall nat
add action=masquerade chain=srcnat out-interface-list=WAN
/ip service
set telnet disabled=yes
set ftp disabled=yes
set www disabled=yes
set api disabled=yes
set winbox address=10.40.99.0/24
set ssh address=10.40.99.0/24
/system identity
set name=branch-gw02
/system ntp client
set enabled=yes
/system ntp client servers
add address=10.10.99.123
