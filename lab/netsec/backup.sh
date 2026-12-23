#!/usr/bin/env bash
# backup.sh: back up r1's running configuration into a git repository on the
# management side, the way Oxidized or RANCID back up switches and routers.
#   ./backup.sh          take a backup now; commit only if something changed
#   ./backup.sh log      list the backups
#   ./backup.sh diff     what changed in the last backup
cd "$(dirname "$0")"
REPO=/var/lab/backups
g() { ./n.sh sw git -C "$REPO" -c user.name=config-backup -c user.email=backup@lab.invalid "$@"; }
case "${1:-take}" in
  take)
    ./n.sh sw sh -c "mkdir -p $REPO/r1 && cd $REPO && [ -d .git ] || git init -q -b main ."
    ./n.sh r1 nft list ruleset > /dev/null   # fail early if r1 is not running
    ./n.sh r1 sh -c "nft -s list ruleset > $REPO/r1/nftables.conf   # -s: without counters, which change every second
      cp \"\$(ps -o args= -C snmpd | sed -n 's/.* -c \([^ ]*\).*/\1/p' | head -1)\" $REPO/r1/snmpd.conf
      cp /lab/conf/dnsmasq-r1.conf $REPO/r1/dhcp.conf"
    g add -A
    if g diff --cached --quiet; then echo "r1: no change since the last backup"
    else g commit -q -m "r1 backup $(date -u +%Y-%m-%dT%H:%MZ)" && g log -1 --stat --format='%h %s' | sed '/^$/d'; fi ;;
  log)  g log --format='%h %ad %s' --date=format:%H:%M:%S ;;
  diff) g show --format='%h %s' HEAD | sed '/^$/d' ;;
esac
