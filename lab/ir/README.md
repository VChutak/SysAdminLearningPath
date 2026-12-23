# Incident response and forensics lab (S10)

The morning after an overnight break-in on a small company file server. You respond:
triage the live host, preserve evidence, build a timeline, work out what happened and
what was taken, then recover from backups the attacker could not touch.

The office is four containers on an internal network (`10.79.0.0/24`):

- **files01**: the file server (Ubuntu 24.04 with systemd, SSH, cron). It forwards
  every log line to the log host, and backs up `/srv/share` to the backup server each
  night with restic.
- **loghost**: central syslog. It keeps a copy of files01's logs, so they survive even
  if the local ones are tampered with.
- **backup**: a restic REST server in **append-only** mode. files01 can add snapshots
  but cannot delete or overwrite them, even as root with the repository password.
- **proxy**: a Squid proxy, the only way out to the internet. Its access log records
  every outbound request.

`seed.sh` puts files01 into the state it would be in after a compromise. It is a lab
fixture, **not an attack tool and not malware**: it signs in once over the VPN with an
account whose password had leaked (dave), and from that session writes a few static
indicators (an extra SSH key for root, a cron entry and an inert placeholder binary
made to look old, one outbound request to an unfamiliar host) and removes the finance
and HR files, leaving ransom notes. There is no beacon, no live payload, no data theft
and no log tampering. Everything worth learning is in the response.

Needs Docker with Compose, Python 3, and about 2 GB of disk. files01 runs privileged
for systemd: use a lab machine or VM, not a server you care about.

## Run it

```bash
./get-tools.sh                 # download UAC (DFIR triage collector), checksum verified
./up.sh                        # start the office, create the backup repo, take backups
./seed.sh                      # the morning after: put files01 into the compromised state
./triage.sh                    # live response: volatile state, logins, persistence, new files
./collect.sh                   # preserve evidence with UAC, hash it for chain of custody
python3 timeline.py --from 03:58 --to 04:02    # one timeline from logs + filesystem
./restore.sh                   # show the backups survived (append-only) and recover the share
```

## Tools

| Command | What it does |
| :--- | :--- |
| `./triage.sh` | Read-only live response on files01: who is on, listening and outbound sockets, process tree, logins, cron, root keys, recently written files |
| `./collect.sh` | Run UAC against files01, copy the archive into `evidence/` and record its SHA-256 |
| `python3 timeline.py [--from HH:MM --to HH:MM] [--grep TEXT] [--logs-only]` | Merge the log host and the collected filesystem metadata into one time-ordered story; flags a timestomp (old mtime, recent ctime) |
| `./restore.sh [SNAPSHOT]` | Show the attacker's refused (403) deletion attempts, check the backups, and restore `/srv/share` to a staging area |

## Notes

- The log host, the proxy log and the backup server all live on other machines, so
  their evidence survives anything done to files01. That is the point of the design.
- `seed.sh` compresses one night into a few seconds, so the login, the privilege
  escalation and the file changes share the same second in the timeline. On a real
  host they would be minutes or hours apart; the order and the ctime evidence are what
  matter.
- The "encryption" is simply the files removed and a note left; the originals are in
  the backups. The outbound request and the external host (`sync.example.net`) are a
  lab stand-in so the proxy log has something to find.
- Stop with `docker compose --profile attacker down -v`.
