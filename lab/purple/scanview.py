#!/usr/bin/env python3
"""scanview.py: what a scan looks like from web01's side.

  scanview.py            the packet view: per source, ports probed, answers, and the
                         pattern that tells a half-open SYN scan from full connections
  scanview.py --logs     what the services themselves wrote down (sshd, nginx)
Reads out/capture.pcap (from capture.sh) with tcpdump inside the scanner image."""
import collections, re, subprocess, sys
from pathlib import Path
OUT = Path(__file__).resolve().parent / "out"
WEB = "10.88.0.10"

def packets():
    txt = subprocess.run(["docker", "run", "--rm", "-v", f"{OUT}:/out", "purple-scanner:lab",
                          "tcpdump", "-nn", "-tt", "-r", "/out/capture.pcap", "tcp"],
                         capture_output=True, text=True).stdout
    pat = re.compile(r"^(\d+\.\d+) IP (\d+\.\d+\.\d+\.\d+)\.(\d+) > (\d+\.\d+\.\d+\.\d+)\.(\d+): Flags \[([^\]]+)\]")
    for line in txt.splitlines():
        m = pat.match(line)
        if m: yield float(m[1]), m[2], int(m[3]), m[4], int(m[5]), m[6]

def packet_view():
    src = collections.defaultdict(lambda: {"syn": set(), "open": set(), "closed": set(), "rst_after_open": 0,
                                           "full": 0, "pkts": 0, "t": []})
    for t, s, sp, d, dp, fl in packets():
        if d == WEB:
            x = src[s]; x["pkts"] += 1; x["t"].append(t)
            if fl == "S": x["syn"].add(dp)
            elif fl == "R": x["rst_after_open"] += 1
            elif fl == ".": x["full"] += 1
        elif s == WEB and d in src:
            if fl == "S.": src[d]["open"].add(sp)
            elif fl.startswith("R"): src[d]["closed"].add(sp)
    for s, x in src.items():
        span = max(x["t"]) - min(x["t"]) if x["t"] else 0
        print(f"source {s}: {x['pkts']} packets to {WEB} in {span:.1f} s")
        print(f"  SYN probes to {len(x['syn'])} distinct ports")
        print(f"  answered SYN-ACK (open): {', '.join(map(str, sorted(x['open']))) or 'none'}")
        print(f"  answered RST (closed): {len(x['closed'])} ports")
        print(f"  source reset after SYN-ACK: {x['rst_after_open']} times; plain ACKs: {x['full']}")
        verdict = ("half-open SYN scan: the source never completes a handshake it does not need"
                   if x["rst_after_open"] and x["full"] < len(x["open"]) * 3 else
                   "full connections: services were actually talked to (connect or version scan)")
        if len(x["syn"]) > 100: print(f"  pattern: {verdict}")
        else: print("  pattern: few ports; completed connections mean a service was talked to")

def log_view():
    run = lambda *c: subprocess.run(["docker", "exec", "web01", *c], capture_output=True, text=True).stdout
    ssh = [l for l in run("journalctl", "-u", "ssh", "--no-pager", "-o", "short-iso").splitlines() if "10.88.0.5" in l]
    print(f"== sshd ({len(ssh)} lines from 10.88.0.5) ==")
    for l in ssh[-6:]: print(l)
    web = [l for l in run("cat", "/var/log/nginx/access.log").splitlines() if l.startswith("10.88.0.5")]
    print(f"== nginx ({len(web)} requests from 10.88.0.5) ==")
    for l in web[-8:]: print(l)

if __name__ == "__main__":
    log_view() if "--logs" in sys.argv else packet_view()
