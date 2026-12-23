#!/usr/bin/env bash
# seed.sh: a LAB FIXTURE. It puts files01 into the state it would be in the morning
# after an overnight compromise, so you can practise the response. It is not an attack
# tool and contains no attack technique: it signs in once over the VPN with an account
# whose password was reused and leaked (dave), and from that session it writes a few
# static indicators and removes the share. There is no malware, no beacon, no data
# theft and no log tampering. The point of the lab is everything that comes after.
#
# What it leaves behind on files01, for you to find:
#   - auth log: one failed then one successful login for dave from the VPN pool
#   - an extra key in /root/.ssh/authorized_keys (a way back in)
#   - /etc/cron.d/sysupdate and an inert /usr/local/bin/sysupdate, its mtime set to
#     match /usr/bin/ls to look old (timestomping)
#   - one outbound request through the proxy to an unfamiliar host (sync.example.net)
#   - the finance and HR files gone, replaced by README-RESTORE.txt ransom notes
# The nightly backups on the append-only server are untouched: recovery is the lab.
set -euo pipefail
cd "$(dirname "$0")"
docker compose --profile attacker up -d drop attacker 2>&1 | grep -v "^ *\(Container\|Network\)" || true
L="docker exec -i ir-attacker"
SSH="ssh -o StrictHostKeyChecking=no -o ConnectTimeout=5"
$L sh -c '[ -f /tmp/k ] || ssh-keygen -q -t ed25519 -N "" -C backup@nas02 -f /tmp/k'
PUB=$($L cat /tmp/k.pub)
echo "seeding the aftermath at $(date -u +%T)"
# one failed sign-in (wrong password), then the real one: realistic auth-log evidence
$L sshpass -p 'Autumn2026' $SSH dave@files01 true 2>/dev/null || true
$L sshpass -p 'Autumn2026!' $SSH dave@files01 "sudo env PUBKEY='$PUB' bash -s" <<'REMOTE' >/dev/null 2>&1
set -e
# a way back in
mkdir -p /root/.ssh && chmod 700 /root/.ssh
echo "$PUBKEY" >> /root/.ssh/authorized_keys
# an inert placeholder binary and a cron entry that references it, made to look old
printf '#!/bin/sh\n# lab fixture: inert placeholder, does nothing\nexit 0\n' > /usr/local/bin/sysupdate
chmod 755 /usr/local/bin/sysupdate
touch -r /usr/bin/ls /usr/local/bin/sysupdate
echo '*/5 * * * * root /usr/local/bin/sysupdate' > /etc/cron.d/sysupdate
# one outbound request to an unfamiliar host, so the proxy log has something to find
http_proxy=http://proxy:3128 curl -s -m 5 -A 'Wget/1.21' http://sync.example.net/ >/dev/null || true
# impact: the finance and HR data is removed and ransom notes are left
find /srv/share/finance /srv/share/hr -type f -delete
for d in /srv/share /srv/share/finance /srv/share/hr /srv/share/projects; do
  printf 'YOUR FILES HAVE BEEN TAKEN AND YOUR SHARE WIPED.\nWe copied your data. Pay within 72 hours or it is published.\n(lab fixture: this is a training exercise, not a real ransom note)\n' > "$d/README-RESTORE.txt"
done
REMOTE
echo "done at $(date -u +%T). files01 looks like the morning after."
