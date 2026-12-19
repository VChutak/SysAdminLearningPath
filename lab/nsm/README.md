# Network security monitoring lab

A small Docker network for the Security track's S04 spine. A victim machine
browses a web shop while an "attacker" scans the network, runs an HTTPS beacon,
smuggles a file out in DNS queries and uploads a large archive. A sensor that
shares the victim's network interface records every packet; Zeek and Suricata
then analyse the recording. Nothing leaves your computer.

| Machine | Address | Role |
| --- | --- | --- |
| victim | 172.28.0.10 | runs `victim.sh` |
| web | 172.28.0.20 | the shop: HTTP and HTTPS (`www.shop.example`) |
| dns | 172.28.0.53 | answers for the lab's names (`dns.py`) |
| c2 | 172.28.0.66 | the attacker: HTTPS 443, HTTP 8080 (`update.cdn-check.example`) |
| sensor | (victim's interface) | `tcpdump` into `out/lab.pcap` |

You need Docker (Docker Desktop, or Docker Engine on Linux), `jq` and Python 3.

    ./run.sh          # record out/lab.pcap: about 4 minutes
    ./zeek.sh         # Zeek logs in out/zeek/ (JSON)
    ./suricata.sh     # Suricata alerts with local.rules in out/suricata/eve.json
    ./suricata.sh et  # also run the ET Open ruleset (downloads it; needs internet); EXTERNAL_NET=any ./suricata.sh et widens it
    python3 beacons.py

The files in `out/` are written by containers running as root; on Linux,
remove them with `sudo rm -rf out` when you are done. Images used:
`nicolaka/netshoot`, `python:3.12-alpine`, `zeek/zeek:lts`, `jasonish/suricata:7.0`.
