---
title: "Fix an SELinux Denial"
type: runbook
tags: [runbook, selinux, security, rhcsa]
created: 2026-12-15
verified: 2026-12-15
---
> [!abstract] Goal
> A service on RHEL fails with "Permission denied" although file modes and ownership look right. Find the SELinux denial, identify which of the three usual causes it is (file label, port, boolean), and fix it so the fix survives a relabel and a reboot.

## Before you start

- [ ] Root or sudo access
- [ ] `semanage` is installed (`sudo dnf install policycoreutils-python-utils`)
- [ ] Optional: `setroubleshoot-server` for readable explanations (`sealert`)
- [ ] You know which service fails and what it tried to do (read a file, bind a port, connect out)

## Steps

### 1. Confirm SELinux is involved

```bash
getenforce                                   # Enforcing
sudo ausearch -m AVC,USER_AVC -ts recent     # denials from the last 10 minutes
```

No AVC lines means SELinux is probably not the cause: go back to permissions, the service log and the firewall. To be sure, run `sudo setenforce 0`, retry once, then `sudo setenforce 1` straight away. If it works only in permissive mode, it is SELinux.

### 2. Read the denial

```bash
sudo ausearch -m AVC -ts recent | audit2why
sudo sealert -a /var/log/audit/audit.log     # if setroubleshoot is installed
```

Look at three fields: the action in `{ }` (`read`, `name_bind`, `name_connect`), the process type `scontext=...:httpd_t` and the target type `tcontext=...:user_home_t`.

### 3a. Wrong file label (most common)

Symptom: `{ read }` or `{ getattr }` with a `tcontext` like `user_home_t`, `admin_home_t` or `default_t`. Typical after `mv` from a home directory, or for content in a non-standard path such as `/srv/web`.

```bash
# Record the right type for the path, then apply it:
sudo semanage fcontext -a -t httpd_sys_content_t '/srv/web(/.*)?'
sudo restorecon -Rv /srv/web
```

If the files are in the standard location (`/var/www/html`), only the second command is needed.

### 3b. Non-standard port

Symptom: `{ name_bind }` with `src=8081` (or the service log says it cannot bind).

```bash
sudo semanage port -l | grep http_port_t     # which ports the type already allows
sudo semanage port -a -t http_port_t -p tcp 8081
```

If the port is already assigned to another type, use `-m` instead of `-a`.

### 3c. A boolean is off

Symptom: `{ name_connect }` from `httpd_t`, or `audit2why` says "Was caused by: The boolean ... was set incorrectly".

```bash
getsebool -a | grep httpd
sudo setsebool -P httpd_can_network_connect on     # -P makes it persistent
```

### 4. Restart the service and retry

```bash
sudo systemctl restart httpd
```

## Verify

```bash
sudo ausearch -m AVC -ts recent          # no new denials
ls -Zd /srv/web                          # shows httpd_sys_content_t
sudo semanage fcontext -l -C             # your local file-context rules
sudo semanage port -l -C                 # your local port rules
```

Then run `sudo restorecon -Rnv /srv/web`: no output means a future full relabel will keep your labels.

## Roll back

```bash
sudo semanage fcontext -d '/srv/web(/.*)?' && sudo restorecon -Rv /srv/web
sudo semanage port -d -t http_port_t -p tcp 8081
sudo setsebool -P httpd_can_network_connect off
```

## Pitfalls

- `chcon` instead of `semanage fcontext`: works until the next `restorecon` or relabel, then breaks again.
- `setsebool` without `-P`: lost at reboot.
- `setenforce 0` or `SELINUX=permissive` as the "fix": that turns off the protection; it is a diagnostic step only.
- `audit2allow -M` as the first answer: it writes a policy that allows exactly what was denied, often more than intended. Use it only when no label, port or boolean fits.
- No AVCs although SELinux blocks: some denials are hidden by `dontaudit` rules. `sudo semodule -DB` shows them; `sudo semodule -B` hides them again.
- The firewall also needs the port: `firewall-cmd --permanent --add-port=8081/tcp && firewall-cmd --reload`.

## Related notes

- [[SELinux]]
- [[Web Servers & Reverse Proxy]]
- [[Firewall & Packet Filtering]]
- [[Diagnosing System Issues]]
