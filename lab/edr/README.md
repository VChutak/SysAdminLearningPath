# EDR and threat hunting lab (S07)

One Ubuntu 24.04 server, `web01`, running systemd, SSH, cron and nginx, with three kinds of endpoint telemetry:

- **edr-sensor**: a small eBPF sensor (bpftrace on the `execve` and `inet_sock_set_state` tracepoints) that writes every program start and outgoing TCP connection to `/var/log/edr/events.jsonl`, with parent PID, user and full command line
- **osquery 5.25**: SQL over the live system, plus file integrity monitoring of persistence locations and temporary directories
- **Velociraptor 0.77**: VQL queries and artifacts, run locally without a server

A second container plays the attacker: it guesses alice's SSH password, logs in, looks around and plants nine kinds of persistence as root. The command-and-control addresses are documentation ranges (203.0.113.0/24, 198.51.100.0/24) that never answer, so nothing leaves the lab.

Needs Docker with Compose, about 2 GB of disk and 1 GB of memory, and Python 3 with PyYAML (`pip install pyyaml`) for `detect.py`. The containers run privileged (eBPF needs it): use a lab machine or VM, not a server you care about.

## Run it

```bash
./up.sh                         # download tools (checksums verified), build, start web01, take the baseline
./intrusion.sh                  # the attack, about 10 seconds
./snapshot.sh after && python3 diff.py out/baseline.json out/after.json
```

## Tools

| Command | What it does |
| :--- | :--- |
| `python3 tree.py TEXT [--all]` | Process tree around every program start whose command line contains TEXT: ancestors, children, connections |
| `./hunt.sh [PATTERN]` | Run the osquery hunts in `hunts/` (all, or those whose file name matches) |
| `./snapshot.sh NAME` / `python3 diff.py OLD NEW` | Persistence inventory now, and what changed between two inventories |
| `python3 fim.py [--since HH:MM]` | Files created or changed in watched places, one line per file |
| `python3 detect.py [--since HH:MM:SS] [--json]` | Run the Sigma-style rules in `rules/` over sensor and file events; lists rules that stayed silent |
| `./vr.sh vql/FILE.vql`, `./vr.sh ARTIFACT`, `./vr.sh list` | Velociraptor: a query file, a built-in artifact, or the list of Linux artifacts |
| `./win-hunt.py persist`, `./win-hunt.py stack pair` | Windows persistence and stacking over the S05 recordings (`../siem/get-data.sh` first) |

## Notes

- The sensor sees only programs started after it, and only in web01's PID namespace. bpftrace limits strings to 128 bytes, so very long command lines are cut.
- osquery's file events miss a file created in a directory that did not exist a moment before (the watch on the new directory is added too late): look for `kworkerd` in `fim.py` output.
- Velociraptor 0.77.6's published SHA-256 on the download page differed from the release asset when this lab was built; `get-tools.sh` pins the asset's hash. Check the release page yourself when you update the version.
- Stop with `docker compose --profile attacker down -v`.
