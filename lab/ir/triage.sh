#!/usr/bin/env bash
# triage.sh: live response on files01, read-only. The first questions on a host you
# think is compromised, in order of volatility (most fleeting first). It changes
# nothing and collects nothing to keep; collect.sh does the preserving.
set -euo pipefail
cd "$(dirname "$0")"
X="docker exec files01"
line(){ printf '\n== %s ==\n' "$1"; }
line "who is logged in now";                $X who
line "listening sockets and owning process"; $X ss -tulpn 2>/dev/null | grep LISTEN || true
line "outbound connections";                $X ss -tnp 2>/dev/null | grep -v LISTEN | grep ESTAB || echo "none"
line "process tree";                        $X ps -eo pid,ppid,user,etimes,cmd --forest | head -40
line "recent root logins (last)";           $X last -n 8 2>/dev/null || echo "wtmp unavailable"
line "cron jobs in /etc/cron.d";            $X ls -l /etc/cron.d
line "root authorized_keys";                $X sh -c 'cat /root/.ssh/authorized_keys 2>/dev/null || echo "(none)"'
line "files written in the last day under /root, /usr/local, /etc/cron.d and /srv/share";
  $X find /root /usr/local /etc/cron.d /srv/share -xdev -type f -mtime -1 -not -path '*/.cache/*' 2>/dev/null | head -40
  echo "  (a timestomped file keeps an old mtime and hides from this: compare mtime with ctime, see timeline.py)"
