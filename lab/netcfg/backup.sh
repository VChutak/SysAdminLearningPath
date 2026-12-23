#!/usr/bin/env bash
# backup.sh [take|log|diff]: save the routers' running configs over SSH into a
# git repository (/var/lab/backups), one commit per change, as Oxidized or
# RANCID do. "log" lists the commits, "diff" shows what the last one changed.
cd "$(dirname "$0")"; . ./lib.sh
B=/var/lab/backups; g() { git -C $B -c user.name=backup -c user.email=backup@lab.example "$@"; }
[ -d $B/.git ] || { mkdir -p $B; git init -q $B; }
case ${1:-take} in
  take)
    for r in r1 r2; do running $r > $B/$r.conf; done
    g add -A
    if g diff --cached --quiet; then echo "no change since the last backup"
    else g commit -q -m "backup $(date -u +%Y-%m-%dT%H:%MZ)"; g log --oneline -1 --stat | cat; fi ;;
  log)  g log --format='%h %ad %s' --date=format:'%Y-%m-%d %H:%M' | cat ;;
  diff) g show --format='%h %s' HEAD | cat ;;
  *) echo "usage: backup.sh [take|log|diff]"; exit 1 ;;
esac
