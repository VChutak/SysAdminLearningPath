# mkvlan.py OUT.pcap: write four Ethernet frames (untagged, 802.1Q, priority-tagged,
# double-tagged) to a pcap file, to read with: tcpdump -enn -r OUT.pcap
# Needs Scapy: python3 -m venv ~/scapy && ~/scapy/bin/pip install scapy
import sys
from scapy.all import Ether, Dot1Q, ARP, IP, ICMP, wrpcap
h1, h2, h3, bc = "02:00:00:00:10:01", "02:00:00:00:10:02", "02:00:00:00:10:03", "ff:ff:ff:ff:ff:ff"
f = [
  # access port to h1: untagged
  Ether(src=h1, dst=bc)/ARP(op=1, hwsrc=h1, psrc="10.10.0.1", pdst="10.10.0.3"),
  # the same frame on the trunk sw1->sw2: tagged VLAN 10
  Ether(src=h1, dst=bc)/Dot1Q(vlan=10)/ARP(op=1, hwsrc=h1, psrc="10.10.0.1", pdst="10.10.0.3"),
  # h2's traffic on the trunk: VLAN 20, priority 5 (voice)
  Ether(src=h2, dst=h3)/Dot1Q(vlan=20, prio=5)/IP(src="10.20.0.2", dst="10.20.0.9")/ICMP(),
  # double-tagged frame: the VLAN-hopping trick (outer tag = native VLAN 1)
  Ether(src="02:00:00:00:66:66", dst=h3)/Dot1Q(vlan=1)/Dot1Q(vlan=10)/IP(src="10.66.0.6", dst="10.10.0.3")/ICMP(),
]
wrpcap(sys.argv[1], f)
