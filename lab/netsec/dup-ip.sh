#!/usr/bin/env bash
# dup-ip.sh: someone types the gateway's address, 10.20.10.1, into the printer's
# static settings. The printer announces "10.20.10.1 is at my MAC" (a gratuitous
# ARP, which devices send when they take an address), and keeps answering ARP
# requests for it. Show what h1 believes, then fix the printer.
cd "$(dirname "$0")"
./n.sh h1 ping -c1 -W1 10.20.10.1 >/dev/null   # h1 has the real gateway in its ARP cache
echo "h1 before: $(./n.sh h1 ip neigh show 10.20.10.1)"
./n.sh prn ip addr add 10.20.10.1/24 dev eth0 2>/dev/null
./n.sh prn arping -q -U -c 2 -I eth0 -s 10.20.10.1 10.20.10.1
echo "h1 after:  $(./n.sh h1 ip neigh show 10.20.10.1)"
if ./n.sh h1 curl -s -m 3 -o /dev/null http://10.20.20.10/; then echo "h1 -> web server: works"; else echo "h1 -> web server: fails"; fi
./n.sh prn ip addr del 10.20.10.1/24 dev eth0   # someone fixes the printer

