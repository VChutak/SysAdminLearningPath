#!/usr/bin/env bash
# reach.sh: can the two LANs reach each other, and which way does r1 route?
ip netns exec h1 ping -c2 -W1 -q 192.168.20.10 | sed -n 's/^\(.*packets transmitted.*\)$/h1 -> h2: \1/p'
ip netns exec r1 vtysh -N r1 -c 'show ip route 192.168.20.0/24' 2>/dev/null | grep -E 'Known via|via|directly'
