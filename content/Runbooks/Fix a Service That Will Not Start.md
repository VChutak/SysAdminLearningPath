---
title: "Fix a Service That Will Not Start"
type: runbook
tags: [runbook, systemd, troubleshooting, rhcsa]
created: 2026-12-15
verified: 2026-12-15
---
> [!abstract] Goal
> `systemctl start` fails or the unit ends up in `failed`. Read what systemd and the service itself say, narrow it down to the config, the unit file, the port, permissions or SELinux, fix it, and make sure it also starts at boot.

## Before you start

- [ ] Root or sudo access
- [ ] The unit name (`systemctl list-units --type=service --all | grep <name>`)
- [ ] A copy of any config file before you edit it (`cp -a file file.bak`)

## Steps

### 1. Read the status and the log

```bash
systemctl status <unit>                          # state, exit code, last log lines
journalctl -u <unit> -b --no-pager -n 50         # this boot, last 50 lines
```

The status line tells you which kind of failure it is:

| You see | Meaning | Look at |
| :--- | :--- | :--- |
| `status=203/EXEC` | The program in `ExecStart=` could not be run | Path, execute bit, SELinux label |
| `status=217/USER` | `User=` does not exist | `getent passwd <user>` |
| `status=200/CHDIR` | `WorkingDirectory=` missing or not accessible | The directory |
| `status=1/FAILURE` | The program started and exited with an error | Its own log lines |
| `Result: start-limit-hit` | It failed too often in a short time | The first failure in the journal |
| `Result: timeout` | It did not report ready in time | `Type=`, slow start, dependencies |

### 2. Test the service's own configuration

Most daemons can check their config without starting:

```bash
sudo sshd -t
sudo nginx -t
sudo httpd -t            # RHEL (apachectl configtest)
sudo apache2ctl -t       # Ubuntu
sudo named-checkconf
```

### 3. Check the unit file

```bash
systemctl cat <unit>                     # the unit plus every drop-in
sudo systemd-analyze verify <unit>       # syntax and missing executables
```

After editing a unit or drop-in, always run `sudo systemctl daemon-reload`.

### 4. Check the port

```bash
sudo ss -tlnp | grep ':<port>'
```

If another process already listens there ("Address already in use"), stop it or change the port.

### 5. Check SELinux (RHEL)

```bash
sudo ausearch -m AVC -ts recent -c <program>
```

A denial for a non-standard port or file location: see [[Fix an SELinux Denial]].

### 6. Clear the failure counter and start again

```bash
sudo systemctl reset-failed <unit>
sudo systemctl start <unit>
```

### 7. Make it start at boot

```bash
sudo systemctl enable --now <unit>
```

## Verify

```bash
systemctl is-active <unit>        # active
systemctl is-enabled <unit>       # enabled
journalctl -u <unit> -b -n 5      # no errors after the last start
```

Then test the service itself (connect to the port, `curl` the page, log in over SSH).

## Roll back

Restore the backed-up config (`cp -a file.bak file`), remove any drop-in you added under `/etc/systemd/system/<unit>.d/`, then `systemctl daemon-reload` and `systemctl restart <unit>`.

## Pitfalls

- Editing the unit in `/usr/lib/systemd/system/`: a package update overwrites it. Use `systemctl edit <unit>` (a drop-in in `/etc`).
- Forgetting `daemon-reload`: systemd keeps running the old unit and warns "changed on disk".
- `systemctl start` without `enable`: works now, gone after the reboot the RHCSA grader does.
- A masked unit (`Loaded: masked`) cannot start at all: `systemctl unmask <unit>`.
- The real error is often a few lines above the last one in the journal; read upwards.

## Related notes

- [[Checking Service Status]]
- [[Checking Service Logs]]
- [[Starting / Stopping Services]]
- [[Creating New Services]]
- [[SELinux]]
