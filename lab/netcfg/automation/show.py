#!/usr/bin/env python3
"""show.py COMMAND: run one show command on every router over SSH (Netmiko)."""
import sys

from netmiko import ConnectHandler

ROUTERS = {"r1": "10.40.99.11", "r2": "10.40.99.12"}


def connect(host):
    # device_type cisco_ios: FRRouting's CLI behaves like IOS for these commands
    return ConnectHandler(device_type="cisco_ios", host=host, username="netops",
                          use_keys=True, key_file="/var/lab/keys/netops", allow_agent=False)


if __name__ == "__main__":
    cmd = " ".join(sys.argv[1:]) or "show ip ospf neighbor"
    for name, host in ROUTERS.items():
        with connect(host) as c:
            print(f"===== {name} ({c.find_prompt()}) {cmd}")
            print(c.send_command(cmd).strip())
