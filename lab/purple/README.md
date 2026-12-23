# purple: offensive basics, done the defender's way

Lab for [[S13 - Offensive Basics for Defenders]]. It reuses web01 from the S07 lab
(`../edr`: Ubuntu with systemd, SSH, nginx, an eBPF exec/connect sensor, osquery and
Sigma-style rules) and adds a scanner on a fixed lab network, 10.88.0.0/24:

| Host | Address | Role |
|---|---|---|
| scanner | 10.88.0.5 | the tester: nmap and tcpdump, nothing else |
| web01 | 10.88.0.10 | the target, with its EDR telemetry |

The lab teaches how attacks are tested without attacking anything: a written scope that
the scan wrapper enforces, scanning only the lab and reading the scan from the target's
side, auditing and closing the paths from a local account to root, and running harmless
technique tests to measure which ones your detections catch. There are no exploits, no
vulnerable services and no attack tooling. The purple-lab network is internal: nothing
leaves the lab.

## Needs
Docker with Compose, about 3 GB of disk, Python 3 with PyYAML (as for S07). web01 runs
privileged (systemd and eBPF): use a lab machine or VM.

## Files
| File | What it does |
|---|---|
| `up.sh` | starts web01 (via `../edr/up.sh` if needed) and the scanner, adds the weak configuration |
| `scope.txt`, `scope.py`, `scan.sh` | rules of engagement; nmap runs only when the scope allows it; every attempt goes to `out/engagement.log` |
| `capture.sh`, `scanview.py` | capture web01's traffic; summarise a scan from the target's side, and what the services logged |
| `seed-weak.sh` | six common weak spots (sudo rules, SUID copy, capability, writable root-run files, readable secret) |
| `privesc-audit.sh` | read-only audit of the paths from a local account to root, with fixes |
| `harden.sh` | applies the fixes |
| `atomics/*.yml`, `purple.py` | nine harmless tests mapped to ATT&CK, graded against the S07 rules and `rules/` |
| `rules/` | the detections you add after the first purple run (empty at first) |
| `solutions/` | two worked rules for the first gaps; copy them to `rules/` after trying yourself |
| `osq-seen.sh` | which osquery sources saw a path: for "rule silent: rule or telemetry?" |

## Run
```bash
./up.sh
./scan.sh 10.88.0.0/24 -sn --exclude 10.88.0.1,10.88.0.5     # host discovery inside scope
./scan.sh 8.8.8.8 -sS                                         # refused: out of scope
./capture.sh start; ./scan.sh 10.88.0.10 -sS -p- --open; ./capture.sh stop
python3 scanview.py
./capture.sh start; ./scan.sh 10.88.0.10 -sV -p 22,80; ./capture.sh stop
python3 scanview.py; python3 scanview.py --logs
docker cp privesc-audit.sh web01:/tmp/ && docker exec web01 bash /tmp/privesc-audit.sh
./harden.sh && docker exec web01 bash /tmp/privesc-audit.sh
python3 purple.py                 # run the tests, grade, clean up
./osq-seen.sh authorized_keys
```
Stop with `docker compose down` here and `docker compose --profile attacker down -v` in `../edr`.
