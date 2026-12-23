#!/usr/bin/env python3
"""rsc-firewall.py EXPORT.rsc: the firewall filter rules of a MikroTik
RouterOS export, numbered per chain in evaluation order."""
import shlex
import sys


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    section, counts = None, {}
    print(f"{'CHAIN':<8} {'#':<3} {'ACTION':<20} MATCH")
    for line in open(sys.argv[1]):
        line = line.strip()
        if line.startswith("/"):
            section = line
            continue
        if section != "/ip firewall filter" or not line.startswith("add "):
            continue
        kv = dict(w.split("=", 1) for w in shlex.split(line[4:]) if "=" in w)
        chain = kv.pop("chain"); action = kv.pop("action")
        kv.pop("comment", None)
        counts[chain] = counts.get(chain, -1) + 1
        match = " ".join(f"{k}={v}" for k, v in kv.items()) or "(everything)"
        print(f"{chain:<8} {counts[chain]:<3} {action:<20} {match}")


if __name__ == "__main__":
    main()
