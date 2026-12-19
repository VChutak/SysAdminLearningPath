# dns.py: a tiny DNS server for the lab. Answers A queries for the lab's names,
# and any name under cdn-check.example with the attacker's address (an attacker
# runs the authoritative server for their own domain, so it sees every query).
import socket, struct

ZONE = {"www.shop.example": "172.28.0.20", "shop.example": "172.28.0.20"}
EVIL = ("cdn-check.example", "172.28.0.66")

def answer(data):
    tid, flags, qd = struct.unpack(">HHH", data[:6])
    i, labels = 12, []
    while data[i]:
        labels.append(data[i + 1 : i + 1 + data[i]].decode(errors="replace"))
        i += data[i] + 1
    qend = i + 5
    qtype = struct.unpack(">H", data[i + 1 : i + 3])[0]
    name = ".".join(labels).lower()
    ip = ZONE.get(name) or (EVIL[1] if name == EVIL[0] or name.endswith("." + EVIL[0]) else None)
    if ip and qtype == 1:
        hdr = struct.pack(">HHHHHH", tid, 0x8180, 1, 1, 0, 0)
        rr = b"\xc0\x0c" + struct.pack(">HHIH", 1, 1, 60, 4) + socket.inet_aton(ip)
        return hdr + data[12:qend] + rr
    rcode = 0x8180 if ip else 0x8183  # no AAAA records: empty answer; unknown names: NXDOMAIN
    return struct.pack(">HHHHHH", tid, rcode, 1, 0, 0, 0) + data[12:qend]

s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
s.bind(("0.0.0.0", 53))
while True:
    data, addr = s.recvfrom(512)
    try:
        s.sendto(answer(data), addr)
    except Exception as e:
        print("bad query from", addr, e)
