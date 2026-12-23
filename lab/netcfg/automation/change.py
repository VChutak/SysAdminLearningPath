#!/usr/bin/env python3
"""change.py ROUTER FILE: apply the config lines in FILE to one router with
Netmiko, then show what changed in the running config and save it.
Lines starting with # are ignored. Try: ./change.py r1 changes/r1-cost.txt"""
import difflib
import sys

from show import ROUTERS, connect


def running(c):
    lines = c.send_command("show running-config").splitlines()
    return [l for l in lines if l.strip() not in ("", "!") and not l.startswith(("Building", "Current"))]


def main():
    if len(sys.argv) != 3 or sys.argv[1] not in ROUTERS:
        sys.exit(__doc__)
    name = sys.argv[1]
    lines = [l.rstrip() for l in open(sys.argv[2]) if l.strip() and not l.startswith("#")]
    with connect(ROUTERS[name]) as c:
        before = running(c)
        c.send_config_set(lines)
        after = running(c)
        diff = list(difflib.unified_diff(before, after, f"{name} before", f"{name} after", lineterm="", n=1))
        print("\n".join(diff) if diff else f"{name}: no change (already configured)")
        if diff:
            c.save_config()
            print(f"{name}: saved")


if __name__ == "__main__":
    main()
